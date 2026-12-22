package org.linguacap.identity;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.linguacap.common.HttpError;

/**
 * Vérifications des pièces d'identité des suiveurs (EVO-102), facultatives et jamais bloquantes. La pièce vit chez
 * Médias (espace privé) ; Identités garde la décision : à vérifier (pending), vérifiée, refusée avec motif, retirée par
 * le suiveur ou expirée à 30 jours. Le fichier est effacé dès la clôture (file_erased_at), rattrapé par le traitement
 * quotidien ; seule demeure la trace « identité vérifiée le …, par … ». Événements : identity.identity_document_submitted,
 * identity.identity_check_verified, identity.identity_check_refused (sans le motif), identity.identity_check_withdrawn,
 * identity.identity_check_expired, sujet identity_check, sans élève.
 */
@ApplicationScoped
class IdentityCheckStore {
    static final int LIST_LIMIT = 200;
    /** Fichiers à effacer par passage du traitement quotidien. */
    static final int ERASE_BATCH = 100;
    private static final String SELECT = """
            select c.id, c.follower_id, c.document_id, c.mime_type, c.status, c.submitted_at, c.expires_at, c.decided_at,
                   c.refusal_reason, c.file_erased_at, f.display_name as follower_name, f.status as follower_status,
                   case when d.admin_rank = 'super' then 'L’équipe LinguaKlar' else d.display_name end as decided_by_name,
                   now() as checked_at
            from identity.identity_checks c
            join identity.profiles f on f.id = c.follower_id
            left join identity.profiles d on d.id = c.decided_by
            """;

    @Inject Database db;

    /** Vérification lue avec le nom du suiveur et celui de l'auteur de la décision (jamais le supra administrateur). */
    record Check(UUID id, UUID followerId, UUID documentId, String mimeType, String status, OffsetDateTime submittedAt,
                 OffsetDateTime expiresAt, OffsetDateTime decidedAt, String refusalReason, OffsetDateTime fileErasedAt,
                 String followerName, String followerStatus, String decidedByName, OffsetDateTime checkedAt) {

        /** Une pièce en attente au-delà de son échéance est expirée, même avant le traitement quotidien. */
        String liveStatus() {
            return "pending".equals(status) && !expiresAt.isAfter(checkedAt) ? "expired" : status;
        }

        IdentityCheckResource.IdentityCheck view() {
            return new IdentityCheckResource.IdentityCheck(id, liveStatus(), mimeType, IdentityStore.text(submittedAt),
                    IdentityStore.text(expiresAt), IdentityStore.text(decidedAt), refusalReason);
        }
    }

    /** Situation d'un suiveur : dernière pièce et date de la vérification réussie. */
    record State(Check latest, OffsetDateTime verifiedAt) {
        IdentityCheckResource.IdentityCheckState view() {
            return new IdentityCheckResource.IdentityCheckState(verifiedAt != null, IdentityStore.text(verifiedAt),
                    latest == null ? null : latest.view());
        }

        boolean pending() {
            return latest != null && "pending".equals(latest.liveStatus());
        }
    }

    State state(UUID followerId) {
        return db.read("read identity check", connection -> state(connection, followerId));
    }

    static State state(Connection connection, UUID followerId) throws SQLException {
        List<Check> latest = list(connection, "where c.follower_id = ? order by c.submitted_at desc, c.id limit 1",
                followerId);
        OffsetDateTime verifiedAt = null;
        try (PreparedStatement query = connection.prepareStatement("""
                select max(decided_at) from identity.identity_checks where follower_id = ? and status = 'verified'
                """)) {
            query.setObject(1, followerId);
            try (ResultSet rows = query.executeQuery()) {
                if (rows.next()) verifiedAt = rows.getObject(1, OffsetDateTime.class);
            }
        }
        return new State(latest.isEmpty() ? null : latest.get(0), verifiedAt);
    }

    /**
     * Enregistre la pièce reçue par Médias (document_id) : vérification en attente pour 30 jours. Rejouée avec la même
     * pièce, renvoie la vérification existante ; 409 si le suiveur a déjà une pièce vérifiée ou en attente.
     */
    Check submit(Account follower, UUID documentId, String mimeType, String requestId) {
        return db.transaction("submit identity document", connection -> {
            lock(connection, follower.id());
            List<Check> existing = list(connection, "where c.document_id = ?", documentId);
            if (!existing.isEmpty()) {
                if (!follower.id().equals(existing.get(0).followerId())) throw HttpError.notFound("Pièce introuvable.");
                return existing.get(0);
            }
            expire(connection, follower.id(), requestId);
            State state = state(connection, follower.id());
            MinorRules.checkSubmission(follower, state.verifiedAt() != null, state.pending());
            UUID id = UUID.randomUUID();
            try (PreparedStatement insert = connection.prepareStatement("""
                    insert into identity.identity_checks (id, follower_id, document_id, mime_type, expires_at)
                    values (?, ?, ?, ?, now() + make_interval(days => ?))
                    """)) {
                insert.setObject(1, id);
                insert.setObject(2, follower.id());
                insert.setObject(3, documentId);
                insert.setString(4, mimeType);
                insert.setInt(5, (int) MinorRules.CHECK_VALIDITY.toDays());
                insert.executeUpdate();
            }
            record(connection, "identity.identity_document_submitted", id, follower.id(), requestId);
            return find(connection, id);
        });
    }

    /** Retire la pièce en attente du suiveur (404 sans pièce en attente) ; son fichier est effacé ensuite. */
    Check withdraw(UUID followerId, String requestId) {
        return db.transaction("withdraw identity document", connection -> {
            lock(connection, followerId);
            List<Check> pending = list(connection, """
                    where c.follower_id = ? and c.status = 'pending' and c.expires_at > now()
                    """, followerId);
            if (pending.isEmpty()) throw HttpError.notFound("Aucune pièce n’attend la vérification.");
            close(connection, pending.get(0).id(), "withdrawn", null, null);
            record(connection, "identity.identity_check_withdrawn", pending.get(0).id(), followerId, requestId);
            return find(connection, pending.get(0).id());
        });
    }

    /** Pièces de l'administration : pending (les plus anciennes d'abord), un autre état ou all (les plus récentes d'abord). */
    List<Check> list(String status) {
        return db.read("list identity checks", connection -> {
            if ("pending".equals(status)) {
                return list(connection, "where c.status = 'pending' and c.expires_at > now() "
                        + "order by c.submitted_at, c.id limit " + LIST_LIMIT);
            }
            if ("expired".equals(status)) {
                return list(connection, "where c.status = 'expired' or (c.status = 'pending' and c.expires_at <= now()) "
                        + "order by c.submitted_at desc, c.id limit " + LIST_LIMIT);
            }
            if ("all".equals(status)) {
                return list(connection, "order by c.submitted_at desc, c.id limit " + LIST_LIMIT);
            }
            return list(connection, "where c.status = ? order by coalesce(c.decided_at, c.submitted_at) desc, c.id limit "
                    + LIST_LIMIT, status);
        });
    }

    Check find(UUID id) {
        return db.read("read identity check", connection -> find(connection, id));
    }

    static Check find(Connection connection, UUID id) throws SQLException {
        List<Check> checks = list(connection, "where c.id = ?", id);
        if (checks.isEmpty()) throw HttpError.notFound("Vérification introuvable.");
        return checks.get(0);
    }

    /**
     * Décision de l'administration (droit identities.verify vérifié par l'appelant) : vérifiée, ou refusée avec motif.
     * 409 si la pièce n'attend plus de décision (déjà traitée, retirée ou expirée). Le fichier est effacé ensuite.
     */
    Check decide(UUID checkId, UUID adminId, boolean verified, String reason, String requestId) {
        return db.transaction("decide identity check", connection -> {
            Check check;
            try (PreparedStatement lock = connection.prepareStatement(
                    "select follower_id from identity.identity_checks where id = ? for update")) {
                lock.setObject(1, checkId);
                try (ResultSet rows = lock.executeQuery()) {
                    if (!rows.next()) throw HttpError.notFound("Vérification introuvable.");
                }
            }
            check = find(connection, checkId);
            if (!"pending".equals(check.liveStatus())) {
                throw HttpError.conflict("expired".equals(check.liveStatus())
                        ? "Cette pièce a expiré : le suiveur peut en envoyer une nouvelle."
                        : "Cette pièce a déjà été traitée.");
            }
            close(connection, checkId, verified ? "verified" : "refused", adminId, verified ? null : reason);
            record(connection, verified ? "identity.identity_check_verified" : "identity.identity_check_refused",
                    checkId, check.followerId(), requestId);
            return find(connection, checkId);
        });
    }

    /** Pièces en attente dont le délai de 30 jours est passé : expirées, avec leur événement (traitement quotidien). */
    int expire(String requestId) {
        return db.transaction("expire identity checks", connection -> expire(connection, null, requestId));
    }

    private int expire(Connection connection, UUID followerId, String requestId) throws SQLException {
        List<UUID[]> expired = new ArrayList<>();
        try (PreparedStatement update = connection.prepareStatement("""
                update identity.identity_checks set status = 'expired', decided_at = now()
                where status = 'pending' and expires_at <= now() and (?::uuid is null or follower_id = ?)
                returning id, follower_id
                """)) {
            FollowerStore.bind(update, followerId, followerId);
            try (ResultSet rows = update.executeQuery()) {
                while (rows.next()) {
                    expired.add(new UUID[] {rows.getObject("id", UUID.class), rows.getObject("follower_id", UUID.class)});
                }
            }
        }
        for (UUID[] item : expired) record(connection, "identity.identity_check_expired", item[0], item[1], requestId);
        return expired.size();
    }

    /** Pièces closes dont le fichier n'est pas encore effacé : documents de Médias. */
    List<UUID> toErase() {
        return db.read("list identity documents to erase", connection -> {
            List<UUID> documents = new ArrayList<>();
            try (PreparedStatement query = connection.prepareStatement("""
                    select document_id from identity.identity_checks
                    where status <> 'pending' and file_erased_at is null
                    order by decided_at, id limit ?
                    """)) {
                query.setInt(1, ERASE_BATCH);
                try (ResultSet rows = query.executeQuery()) {
                    while (rows.next()) documents.add(rows.getObject(1, UUID.class));
                }
            }
            return documents;
        });
    }

    /** Fichiers effacés de Storage : seule la trace de la décision demeure. */
    void erased(List<UUID> documentIds) {
        if (documentIds.isEmpty()) return;
        db.read("record identity documents erased", connection -> {
            try (PreparedStatement update = connection.prepareStatement("""
                    update identity.identity_checks set file_erased_at = now()
                    where document_id = any(?) and status <> 'pending' and file_erased_at is null
                    """)) {
                update.setArray(1, connection.createArrayOf("uuid", documentIds.toArray()));
                return update.executeUpdate();
            }
        });
    }

    /** Pièces à vérifier (« À traiter » de l'administration qui a le droit identities.verify). */
    int pendingCount() {
        return db.read("count identity checks", connection -> {
            try (PreparedStatement query = connection.prepareStatement("""
                    select count(*) from identity.identity_checks where status = 'pending' and expires_at > now()
                    """); ResultSet rows = query.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        });
    }

    /** Suiveurs dont l'identité a été vérifiée, parmi ceux demandés (badge « Identité vérifiée »). */
    static Set<UUID> verified(Connection connection, List<UUID> followerIds) throws SQLException {
        Set<UUID> verified = new HashSet<>();
        if (followerIds.isEmpty()) return verified;
        try (PreparedStatement query = connection.prepareStatement("""
                select distinct follower_id from identity.identity_checks where status = 'verified' and follower_id = any(?)
                """)) {
            query.setArray(1, connection.createArrayOf("uuid", followerIds.toArray()));
            try (ResultSet rows = query.executeQuery()) {
                while (rows.next()) verified.add(rows.getObject(1, UUID.class));
            }
        }
        return verified;
    }

    /** Élèves liés à un suiveur (liens ouverts ou actifs), pour situer la pièce dans la liste de l'administration. */
    Map<UUID, List<IdentityCheckResource.LinkedLearner>> learners(List<UUID> followerIds) {
        return db.read("list followed learners for identity checks", connection -> {
            Map<UUID, List<IdentityCheckResource.LinkedLearner>> learners = new HashMap<>();
            if (followerIds.isEmpty()) return learners;
            try (PreparedStatement query = connection.prepareStatement("""
                    select l.follower_id, l.learner_id, p.display_name, l.status, p.under_15
                    from identity.follower_links l join identity.profiles p on p.id = l.learner_id
                    where l.follower_id = any(?) and l.status in ('invited', 'pending_learner', 'active')
                      and p.status <> 'erased'
                    order by l.created_at
                    """)) {
                query.setArray(1, connection.createArrayOf("uuid", followerIds.toArray()));
                try (ResultSet rows = query.executeQuery()) {
                    while (rows.next()) {
                        learners.computeIfAbsent(rows.getObject("follower_id", UUID.class), key -> new ArrayList<>())
                                .add(new IdentityCheckResource.LinkedLearner(rows.getObject("learner_id", UUID.class),
                                        rows.getString("display_name"), rows.getString("status"),
                                        rows.getBoolean("under_15")));
                    }
                }
            }
            return learners;
        });
    }

    private static void close(Connection connection, UUID id, String status, UUID decidedBy, String reason)
            throws SQLException {
        try (PreparedStatement update = connection.prepareStatement("""
                update identity.identity_checks set status = ?, decided_at = now(), decided_by = ?, refusal_reason = ?
                where id = ? and status = 'pending'
                """)) {
            FollowerStore.bind(update, status, decidedBy, reason, id);
            if (update.executeUpdate() == 0) throw HttpError.conflict("Cette pièce a déjà été traitée.");
        }
    }

    /** Verrou par suiveur : une seule pièce en attente malgré des envois simultanés. */
    private static void lock(Connection connection, UUID followerId) throws SQLException {
        try (PreparedStatement lock = connection.prepareStatement("select pg_advisory_xact_lock(hashtextextended(?, 0))")) {
            lock.setString(1, "identity.identity_checks:" + followerId);
            lock.executeQuery().close();
        }
    }

    private void record(Connection connection, String type, UUID checkId, UUID followerId, String requestId)
            throws SQLException {
        db.record(connection, type, "identity_check", checkId, null, requestId,
                Map.of("checkId", checkId.toString(), "followerId", followerId.toString()));
    }

    private static List<Check> list(Connection connection, String condition, Object... values) throws SQLException {
        try (PreparedStatement query = connection.prepareStatement(SELECT + condition)) {
            FollowerStore.bind(query, values);
            try (ResultSet rows = query.executeQuery()) {
                List<Check> checks = new ArrayList<>();
                while (rows.next()) {
                    checks.add(new Check(rows.getObject("id", UUID.class), rows.getObject("follower_id", UUID.class),
                            rows.getObject("document_id", UUID.class), rows.getString("mime_type"),
                            rows.getString("status"), rows.getObject("submitted_at", OffsetDateTime.class),
                            rows.getObject("expires_at", OffsetDateTime.class),
                            rows.getObject("decided_at", OffsetDateTime.class), rows.getString("refusal_reason"),
                            rows.getObject("file_erased_at", OffsetDateTime.class), rows.getString("follower_name"),
                            rows.getString("follower_status"), rows.getString("decided_by_name"),
                            rows.getObject("checked_at", OffsetDateTime.class)));
                }
                return checks;
            }
        }
    }
}

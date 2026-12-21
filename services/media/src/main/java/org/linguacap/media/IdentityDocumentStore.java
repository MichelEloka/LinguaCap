package org.linguacap.media;

import io.agroal.api.AgroalDataSource;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;

/**
 * Pièces d'identité des suiveurs (EVO-102) dans l'espace privé linguacap-identity-documents : dépôts réservés à noms
 * aléatoires, pièces contrôlées par leurs octets, autorisations de lecture de 60 secondes pour l'administration et
 * fichiers à effacer. Identités tient la décision ; Médias ne sert jamais la pièce qu'à un lecteur autorisé par
 * Identités. Les méthodes statiques prennent la connexion de l'appelant (transaction des tests de base de données).
 */
@ApplicationScoped
class IdentityDocumentStore {
    private static final Logger LOG = Logger.getLogger(IdentityDocumentStore.class);
    static final String BUCKET = StorageSigner.IDENTITY_BUCKET;
    static final int UPLOAD_MINUTES = 30;
    /** Réservations par suiveur sur 24 heures glissantes. */
    static final int DAILY_RESERVATIONS = 10;
    /** Lecture par l'administration : autorisation et adresse signée de 60 secondes. */
    static final int READ_SECONDS = 60;
    /** Pièces reçues jamais rattachées à une vérification d'Identités, effacées après ce délai (jours). */
    static final int ORPHAN_DAYS = 31;
    /** Pièce d'identité d'un suiveur (EVO-102). */
    static final String IDENTITY = "identity";
    /** Scan d'un certificat de langue externe (EVO-109) : jamais retiré comme orphelin, il attend la décision. */
    static final String CERTIFICATE = "certificate";
    static final java.util.Set<String> PURPOSES = java.util.Set.of(IDENTITY, CERTIFICATE);
    /** Fichiers rendus par appel de nettoyage. */
    static final int DISCARD_BATCH = 200;

    @Inject AgroalDataSource dataSource;

    @FunctionalInterface
    interface Work<T> {
        T run(Connection connection) throws SQLException;
    }

    record Document(UUID id, UUID ownerId, String declaredMime, long declaredSize, String uploadPath, String mimeType,
                    Long sizeBytes, String status, String reason, OffsetDateTime createdAt, OffsetDateTime expiresAt) {
        boolean expired() {
            return "pending".equals(status) && expiresAt.isBefore(OffsetDateTime.now());
        }

        long size() {
            return sizeBytes == null ? declaredSize : sizeBytes;
        }
    }

    /** Fichier à effacer de Storage par Identités. */
    record Discarded(UUID id, String path) {}

    Document reserve(UUID ownerId, String mimeType, long size, String purpose) {
        return transaction("reserve identity document", connection -> reserve(connection, ownerId, mimeType, size,
                purpose));
    }

    /** Réserve le nom du dépôt (409 au-delà de 10 réservations en 24 heures). */
    static Document reserve(Connection connection, UUID ownerId, String mimeType, long size) throws SQLException {
        return reserve(connection, ownerId, mimeType, size, IDENTITY);
    }

    /** Réserve le nom du dépôt pour un usage (identity ou certificate). */
    static Document reserve(Connection connection, UUID ownerId, String mimeType, long size, String purpose)
            throws SQLException {
        String extension = MediaRules.identityExtension(mimeType);
        if (extension == null) throw HttpError.badRequest("Ce type de fichier n’est pas accepté.");
        lock(connection, ownerId);
        try (var query = connection.prepareStatement("""
                select count(*) from media.identity_documents
                where owner_id = ? and created_at > now() - interval '24 hours'
                """)) {
            query.setObject(1, ownerId);
            try (var rows = query.executeQuery()) {
                rows.next();
                if (rows.getInt(1) >= DAILY_RESERVATIONS) {
                    throw HttpError.conflict("Trop d’envois de pièce aujourd’hui : réessayez demain.");
                }
            }
        }
        UUID id = UUID.randomUUID();
        try (var insert = connection.prepareStatement("""
                insert into media.identity_documents (id, owner_id, declared_mime, declared_size, upload_path, expires_at,
                                                      purpose)
                values (?, ?, ?, ?, ?, now() + make_interval(mins => ?), ?)
                """)) {
            insert.setObject(1, id);
            insert.setObject(2, ownerId);
            insert.setString(3, mimeType);
            insert.setLong(4, size);
            insert.setString(5, ResourceFileStore.randomName(extension));
            insert.setInt(6, UPLOAD_MINUTES);
            insert.setString(7, purpose);
            insert.executeUpdate();
        }
        return find(connection, id);
    }

    /** Verrou consultatif par suiveur, partagé avec l'effacement du compte (MediaErasure). */
    static void lock(Connection connection, UUID ownerId) throws SQLException {
        try (var lock = connection.prepareStatement("select pg_advisory_xact_lock(hashtextextended(?, 0))")) {
            lock.setString(1, "media.identity_documents:" + ownerId);
            lock.executeQuery().close();
        }
    }

    Document find(UUID id) {
        return read("read identity document", connection -> find(connection, id));
    }

    static Document find(Connection connection, UUID id) throws SQLException {
        try (var query = connection.prepareStatement("select * from media.identity_documents where id = ?")) {
            query.setObject(1, id);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) throw HttpError.notFound("Pièce introuvable.");
                return read(rows);
            }
        }
    }

    Document accept(UUID id, String mimeType, long size) {
        return read("accept identity document", connection -> accept(connection, id, mimeType, size));
    }

    /** Pièce contrôlée : reçue, à vérifier. Null si le dépôt n'était plus en attente (déjà reçu, clos). */
    static Document accept(Connection connection, UUID id, String mimeType, long size) throws SQLException {
        try (var update = connection.prepareStatement("""
                update media.identity_documents
                set status = 'received', mime_type = ?, size_bytes = ?, received_at = now()
                where id = ? and status = 'pending'
                """)) {
            update.setString(1, mimeType);
            update.setLong(2, size);
            update.setObject(3, id);
            if (update.executeUpdate() == 0) return null;
        }
        return find(connection, id);
    }

    void close(UUID id, String status, String reason) {
        read("close identity document", connection -> {
            close(connection, id, status, reason);
            return null;
        });
    }

    /** Dépôt refusé (rejected) ou abandonné (removed) tant qu'il est en attente. */
    static void close(Connection connection, UUID id, String status, String reason) throws SQLException {
        try (var update = connection.prepareStatement("""
                update media.identity_documents
                set status = ?, reason = ?, removed_at = case when ? = 'removed' then now() end
                where id = ? and status = 'pending'
                """)) {
            update.setString(1, status);
            update.setString(2, reason);
            update.setString(3, status);
            update.setObject(4, id);
            update.executeUpdate();
        }
    }

    void grant(UUID actorId, UUID documentId) {
        read("grant identity document", connection -> {
            grant(connection, actorId, documentId);
            return null;
        });
    }

    /** Autorisation de lecture de 60 secondes, au nom de l'administrateur dont Identités a vérifié le droit. */
    static void grant(Connection connection, UUID actorId, UUID documentId) throws SQLException {
        try (var grant = connection.prepareStatement("""
                insert into media.identity_document_grants (actor_id, document_id, expires_at)
                values (?, ?, now() + make_interval(secs => ?))
                on conflict (actor_id, document_id) do update set expires_at = excluded.expires_at
                """)) {
            grant.setObject(1, actorId);
            grant.setObject(2, documentId);
            grant.setInt(3, READ_SECONDS);
            grant.executeUpdate();
        }
        try (var purge = connection.prepareStatement(
                "delete from media.identity_document_grants where expires_at < now() - interval '1 day'")) {
            purge.executeUpdate();
        }
    }

    List<Discarded> discard(List<UUID> ids, boolean stale) {
        return transaction("discard identity documents", connection -> discard(connection, ids, stale));
    }

    /**
     * Retire les pièces demandées par Identités (décision prise, retrait, expiration) et, si stale, les dépôts
     * abandonnés depuis plus de 30 minutes et les pièces d'identité reçues jamais rattachées depuis 31 jours (un scan de
     * certificat attend la décision, sans délai) ; renvoie tous les
     * fichiers retirés pas encore effacés de Storage (rejoué, l'appel les rend de nouveau). Les autorisations de lecture
     * des pièces retirées sont supprimées.
     */
    static List<Discarded> discard(Connection connection, List<UUID> ids, boolean stale) throws SQLException {
        UUID[] wanted = ids == null ? new UUID[0] : ids.toArray(UUID[]::new);
        try (var update = connection.prepareStatement("""
                update media.identity_documents
                set status = 'removed', removed_at = now(),
                    reason = coalesce(reason, case when id = any(?) then 'Pièce retirée après la décision.'
                                                   else 'Envoi abandonné.' end)
                where status <> 'removed'
                      and (id = any(?)
                           or ? and (status = 'pending' and expires_at < now()
                                     or status = 'received' and purpose = 'identity'
                                        and received_at < now() - make_interval(days => ?)))
                """)) {
            update.setArray(1, connection.createArrayOf("uuid", wanted));
            update.setArray(2, connection.createArrayOf("uuid", wanted));
            update.setBoolean(3, stale);
            update.setInt(4, ORPHAN_DAYS);
            update.executeUpdate();
        }
        try (var delete = connection.prepareStatement("""
                delete from media.identity_document_grants
                where document_id in (select id from media.identity_documents where status <> 'received')
                """)) {
            delete.executeUpdate();
        }
        List<Discarded> discarded = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select id, upload_path from media.identity_documents
                where erased_at is null and status in ('rejected', 'removed') and (id = any(?) or ?)
                order by created_at, id limit ?
                """)) {
            query.setArray(1, connection.createArrayOf("uuid", wanted));
            query.setBoolean(2, stale);
            query.setInt(3, DISCARD_BATCH);
            try (var rows = query.executeQuery()) {
                while (rows.next()) discarded.add(new Discarded(rows.getObject("id", UUID.class), rows.getString("upload_path")));
            }
        }
        return discarded;
    }

    int erased(List<UUID> ids) {
        return read("erased identity documents", connection -> erased(connection, ids));
    }

    /** Fichiers effacés de Storage par Identités : seule la ligne (sans le fichier) demeure, jusqu'à l'effacement du compte. */
    static int erased(Connection connection, List<UUID> ids) throws SQLException {
        try (var update = connection.prepareStatement("""
                update media.identity_documents set erased_at = now()
                where id = any(?) and erased_at is null and status in ('rejected', 'removed')
                """)) {
            update.setArray(1, connection.createArrayOf("uuid", ids.toArray(UUID[]::new)));
            return update.executeUpdate();
        }
    }

    static Document read(ResultSet rows) throws SQLException {
        return new Document(rows.getObject("id", UUID.class), rows.getObject("owner_id", UUID.class),
                rows.getString("declared_mime"), rows.getLong("declared_size"), rows.getString("upload_path"),
                rows.getString("mime_type"), (Long) rows.getObject("size_bytes"), rows.getString("status"),
                rows.getString("reason"), rows.getObject("created_at", OffsetDateTime.class),
                rows.getObject("expires_at", OffsetDateTime.class));
    }

    private <T> T read(String operation, Work<T> work) {
        try (Connection connection = dataSource.getConnection()) {
            return work.run(connection);
        } catch (SQLException error) {
            throw failure(operation, error);
        }
    }

    private <T> T transaction(String operation, Work<T> work) {
        try (Connection connection = dataSource.getConnection()) {
            connection.setAutoCommit(false);
            try {
                T result = work.run(connection);
                connection.commit();
                return result;
            } catch (SQLException | RuntimeException error) {
                connection.rollback();
                throw error;
            } finally {
                connection.setAutoCommit(true);
            }
        } catch (SQLException error) {
            throw failure(operation, error);
        }
    }

    private static RuntimeException failure(String operation, SQLException error) {
        LOG.errorf("Media database operation '%s' failed (SQLSTATE %s)", operation, error.getSQLState());
        return HttpError.unavailable("Les pièces d’identité sont temporairement indisponibles.");
    }
}

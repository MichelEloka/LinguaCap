package org.linguacap.media;

import io.agroal.api.AgroalDataSource;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;

/**
 * Pièces jointes de la messagerie (EVO-129) dans l'espace privé linguacap-message-files : dépôts réservés à noms
 * aléatoires (sans identifiant de compte), fichiers contrôlés par leurs octets, rattachement au message (référence
 * donnée par Suivi : l'identifiant d'envoi du message), autorisations de lecture de 5 minutes et fichiers retirés. Suivi
 * décide qui lit un fichier (participants de la conversation) ; Médias ne signe une adresse qu'à sa demande. Les
 * méthodes statiques prennent la connexion de l'appelant (transaction des tests de base de données).
 */
@ApplicationScoped
class MessageFileStore {
    private static final Logger LOG = Logger.getLogger(MessageFileStore.class);
    static final String BUCKET = StorageSigner.MESSAGE_FILES_BUCKET;
    static final int UPLOAD_MINUTES = 30;
    /** Dépôts par personne sur 24 heures glissantes. */
    static final int DAILY_RESERVATIONS = 60;
    /** Lecture : autorisation et adresse signée de 5 minutes. */
    static final int READ_SECONDS = 300;
    /** Fichier reçu jamais joint à un message : retiré après ce délai (heures). */
    static final int ORPHAN_HOURS = 24;
    static final int BATCH = 50;

    @Inject AgroalDataSource dataSource;

    @FunctionalInterface
    interface Work<T> {
        T run(Connection connection) throws SQLException;
    }

    /** Fichier ; status : pending (dépôt attendu), available (contrôlé), rejected, removed ; attachRef : message. */
    record MessageFile(UUID id, UUID ownerId, String fileName, String declaredMime, long declaredSize, String uploadPath,
                       String mimeType, Long sizeBytes, String kind, String status, String reason, UUID attachRef,
                       OffsetDateTime createdAt, OffsetDateTime expiresAt) {
        boolean expired() {
            return "pending".equals(status) && expiresAt.isBefore(OffsetDateTime.now());
        }

        long size() {
            return sizeBytes == null ? declaredSize : sizeBytes;
        }

        String servedMime() {
            return mimeType == null ? declaredMime : mimeType;
        }
    }

    MessageFile reserve(UUID ownerId, String fileName, String mimeType, long size) {
        return transaction("reserve message file", connection -> reserve(connection, ownerId, fileName, mimeType, size));
    }

    /** Réserve le nom du dépôt (409 au-delà de 60 réservations en 24 heures). */
    static MessageFile reserve(Connection connection, UUID ownerId, String fileName, String mimeType, long size)
            throws SQLException {
        lock(connection, ownerId);
        try (var query = connection.prepareStatement(
                "select count(*) from media.message_files where owner_id = ? and created_at > now() - interval '24 hours'")) {
            query.setObject(1, ownerId);
            try (var rows = query.executeQuery()) {
                rows.next();
                if (rows.getInt(1) >= DAILY_RESERVATIONS) {
                    throw HttpError.conflict("Trop de fichiers envoyés aujourd’hui : réessayez demain.");
                }
            }
        }
        UUID id = UUID.randomUUID();
        try (var insert = connection.prepareStatement("""
                insert into media.message_files (id, owner_id, file_name, declared_mime, declared_size, upload_path, kind,
                                                 expires_at)
                values (?, ?, ?, ?, ?, ?, ?, now() + make_interval(mins => ?))
                """)) {
            insert.setObject(1, id);
            insert.setObject(2, ownerId);
            insert.setString(3, MessageFileRules.fileName(fileName, mimeType));
            insert.setString(4, mimeType);
            insert.setLong(5, size);
            insert.setString(6, ResourceFileStore.randomName(MessageFileRules.extension(mimeType)));
            insert.setString(7, MessageFileRules.kind(mimeType));
            insert.setInt(8, UPLOAD_MINUTES);
            insert.executeUpdate();
        }
        return find(connection, id);
    }

    /** Verrou consultatif par auteur, partagé avec l'effacement du compte (MediaErasure). */
    static void lock(Connection connection, UUID ownerId) throws SQLException {
        try (var lock = connection.prepareStatement("select pg_advisory_xact_lock(hashtextextended(?, 0))")) {
            lock.setString(1, "media.message_files:" + ownerId);
            lock.executeQuery().close();
        }
    }

    MessageFile find(UUID id) {
        return read("read message file", connection -> find(connection, id));
    }

    static MessageFile find(Connection connection, UUID id) throws SQLException {
        try (var query = connection.prepareStatement("select * from media.message_files where id = ?")) {
            query.setObject(1, id);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) throw HttpError.notFound("Fichier introuvable.");
                return read(rows);
            }
        }
    }

    List<MessageFile> findAll(Collection<UUID> ids) {
        if (ids.isEmpty()) return List.of();
        return read("read message files", connection -> {
            List<MessageFile> files = new ArrayList<>();
            try (var query = connection.prepareStatement("select * from media.message_files where id = any(?)")) {
                query.setArray(1, connection.createArrayOf("uuid", new LinkedHashSet<>(ids).toArray()));
                try (var rows = query.executeQuery()) {
                    while (rows.next()) files.add(read(rows));
                }
            }
            return files;
        });
    }

    /** Fichier contrôlé : disponible. Null si le dépôt n'était plus en attente. */
    MessageFile accept(UUID id, String mimeType, long size) {
        return read("accept message file", connection -> {
            try (var update = connection.prepareStatement("""
                    update media.message_files set status = 'available', mime_type = ?, size_bytes = ?, finalized_at = now()
                    where id = ? and status = 'pending'
                    """)) {
                update.setString(1, mimeType);
                update.setLong(2, size);
                update.setObject(3, id);
                if (update.executeUpdate() == 0) return null;
            }
            return find(connection, id);
        });
    }

    /** Dépôt refusé (rejected) ou abandonné (removed) tant qu'il est en attente. */
    void close(UUID id, String status, String reason) {
        read("close message file", connection -> {
            try (var update = connection.prepareStatement("""
                    update media.message_files set status = ?, reason = ?, removed_at = case when ? = 'removed' then now() end
                    where id = ? and status = 'pending'
                    """)) {
                update.setString(1, status);
                update.setString(2, reason);
                update.setString(3, status);
                update.setObject(4, id);
                update.executeUpdate();
            }
            return null;
        });
    }

    /**
     * Rattache des fichiers de l'auteur à un message (référence donnée par Suivi) : disponibles, à lui, jamais joints à un
     * autre message (409), rejoué sans effet. Renvoie les fichiers dans l'ordre demandé.
     */
    List<MessageFile> attach(UUID ownerId, List<UUID> ids, UUID ref) {
        return transaction("attach message files", connection -> attach(connection, ownerId, ids, ref));
    }

    static List<MessageFile> attach(Connection connection, UUID ownerId, List<UUID> ids, UUID ref) throws SQLException {
        lock(connection, ownerId);
        List<MessageFile> files = new ArrayList<>();
        for (UUID id : ids) {
            MessageFile file = find(connection, id);
            if (!ownerId.equals(file.ownerId())) throw HttpError.notFound("Fichier introuvable.");
            if (!"available".equals(file.status())) {
                throw HttpError.conflict("pending".equals(file.status()) ? "Un fichier n’est pas encore prêt : attendez la fin de l’envoi."
                        : "Un fichier joint n’est plus disponible : retirez-le puis recommencez.");
            }
            if (file.attachRef() != null && !file.attachRef().equals(ref)) {
                throw HttpError.conflict("Ce fichier est déjà joint à un autre message.");
            }
            if (file.attachRef() == null) {
                try (var update = connection.prepareStatement(
                        "update media.message_files set attach_ref = ?, attached_at = now() where id = ?")) {
                    update.setObject(1, ref);
                    update.setObject(2, id);
                    update.executeUpdate();
                }
                file = find(connection, id);
            }
            files.add(file);
        }
        return files;
    }

    /** Autorisations de lecture de 5 minutes pour ce lecteur (Suivi a vérifié son droit), purge des anciennes. */
    void grant(UUID readerId, Collection<UUID> fileIds) {
        if (fileIds.isEmpty()) return;
        read("grant message files", connection -> {
            try (var grant = connection.prepareStatement("""
                    insert into media.message_file_grants (actor_id, file_id, expires_at)
                    select ?, f.id, now() + make_interval(secs => ?) from media.message_files f
                    where f.id = any(?) and f.status = 'available'
                    on conflict (actor_id, file_id) do update set expires_at = excluded.expires_at
                    """)) {
                grant.setObject(1, readerId);
                grant.setInt(2, READ_SECONDS);
                grant.setArray(3, connection.createArrayOf("uuid", new LinkedHashSet<>(fileIds).toArray()));
                grant.executeUpdate();
            }
            try (var purge = connection.prepareStatement(
                    "delete from media.message_file_grants where expires_at < now() - interval '1 day'")) {
                purge.executeUpdate();
            }
            return null;
        });
    }

    /**
     * Retire des fichiers (message supprimé, compte effacé : leur auteur ou Suivi le demande) et, pour cet auteur, ses
     * dépôts abandonnés et ses fichiers jamais joints depuis 24 heures ; renvoie les chemins à effacer de Storage.
     */
    List<String> remove(UUID ownerId, Collection<UUID> ids) {
        return transaction("remove message files", connection -> remove(connection, ownerId, ids));
    }

    static List<String> remove(Connection connection, UUID ownerId, Collection<UUID> ids) throws SQLException {
        lock(connection, ownerId);
        UUID[] wanted = ids.toArray(UUID[]::new);
        try (var update = connection.prepareStatement("""
                update media.message_files set status = 'removed', removed_at = now(),
                    reason = coalesce(reason, case when id = any(?) then 'Retiré avec son message.' else 'Envoi abandonné.' end)
                where owner_id = ? and status <> 'removed'
                  and (id = any(?) or status = 'pending' and expires_at < now() or status = 'rejected'
                       or status = 'available' and attach_ref is null and finalized_at < now() - make_interval(hours => ?))
                """)) {
            update.setArray(1, connection.createArrayOf("uuid", wanted));
            update.setObject(2, ownerId);
            update.setArray(3, connection.createArrayOf("uuid", wanted));
            update.setInt(4, ORPHAN_HOURS);
            update.executeUpdate();
        }
        try (var delete = connection.prepareStatement("""
                delete from media.message_file_grants
                where file_id in (select id from media.message_files where owner_id = ? and status = 'removed')
                """)) {
            delete.setObject(1, ownerId);
            delete.executeUpdate();
        }
        List<String> paths = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select upload_path from media.message_files
                where owner_id = ? and status in ('removed', 'rejected') and erased_at is null order by created_at limit ?
                """)) {
            query.setObject(1, ownerId);
            query.setInt(2, BATCH);
            try (var rows = query.executeQuery()) {
                while (rows.next()) paths.add(rows.getString(1));
            }
        }
        return paths;
    }

    /** Fichiers effacés de Storage : seule la ligne (sans le fichier) demeure, jusqu'à l'effacement du compte. */
    void erased(UUID ownerId, Collection<String> paths) {
        if (paths.isEmpty()) return;
        read("erased message files", connection -> {
            try (var update = connection.prepareStatement("""
                    update media.message_files set erased_at = now()
                    where owner_id = ? and upload_path = any(?) and erased_at is null and status in ('removed', 'rejected')
                    """)) {
                update.setObject(1, ownerId);
                update.setArray(2, connection.createArrayOf("text", paths.toArray()));
                update.executeUpdate();
            }
            return null;
        });
    }

    static MessageFile read(ResultSet rows) throws SQLException {
        return new MessageFile(rows.getObject("id", UUID.class), rows.getObject("owner_id", UUID.class),
                rows.getString("file_name"), rows.getString("declared_mime"), rows.getLong("declared_size"),
                rows.getString("upload_path"), rows.getString("mime_type"), (Long) rows.getObject("size_bytes"),
                rows.getString("kind"), rows.getString("status"), rows.getString("reason"),
                rows.getObject("attach_ref", UUID.class), rows.getObject("created_at", OffsetDateTime.class),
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
        return HttpError.unavailable("Les pièces jointes sont temporairement indisponibles.");
    }
}

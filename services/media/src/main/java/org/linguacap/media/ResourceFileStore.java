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
import java.util.concurrent.atomic.AtomicLong;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;

/**
 * Fichiers des ressources du professeur (EVO-014) : dépôts réservés dans l'espace privé linguacap-resources, quotas
 * de chaque professeur, fichiers contrôlés, autorisations de lecture de 60 secondes et fichiers à effacer. Les noms
 * des fichiers sont aléatoires et sans lien avec le compte. Les méthodes statiques prennent la connexion de
 * l'appelant (transaction des tests de base de données).
 */
@ApplicationScoped
class ResourceFileStore {
    private static final Logger LOG = Logger.getLogger(ResourceFileStore.class);
    static final String BUCKET = StorageSigner.RESOURCES_BUCKET;
    static final int UPLOAD_MINUTES = 30;
    /** Fichiers effacés par passage, pour garder chaque appel court. */
    static final int PURGE_BATCH = 10;
    /** Purge des autorisations expirées au plus une fois par heure et par instance, au fil des lectures. */
    private static final long GRANT_PURGE_MILLIS = 60 * 60 * 1000L;
    private static final AtomicLong LAST_GRANT_PURGE = new AtomicLong();

    @Inject AgroalDataSource dataSource;

    @FunctionalInterface
    interface Work<T> {
        T run(Connection connection) throws SQLException;
    }

    record TeacherFile(UUID id, UUID ownerId, String kind, String declaredMime, long declaredSize, String uploadPath,
                       String objectPath, String mimeType, Long sizeBytes, Integer width, Integer height, String status,
                       String reason, OffsetDateTime createdAt, OffsetDateTime expiresAt) {
        boolean expired() {
            return "pending".equals(status) && expiresAt.isBefore(OffsetDateTime.now());
        }

        boolean image() {
            return "image".equals(kind);
        }

        /** Type servi : celui du fichier publié (une image PNG trop lourde devient JPEG), sinon celui annoncé. */
        String servedMime() {
            return mimeType == null ? declaredMime : mimeType;
        }

        long size() {
            return sizeBytes == null ? declaredSize : sizeBytes;
        }
    }

    TeacherFile reserve(UUID ownerId, String mimeType, long size) {
        return transaction("reserve teacher file", connection -> reserve(connection, ownerId, mimeType, size));
    }

    /**
     * Réserve le nom du dépôt (et, pour une image, celui du fichier réencodé) après le contrôle des débits et de
     * l'espace du professeur (409). mimeType : type canonique accepté (MediaRules.resourceMime).
     */
    static TeacherFile reserve(Connection connection, UUID ownerId, String mimeType, long size) throws SQLException {
        String kind = MediaRules.resourceKind(mimeType);
        if (kind == null) throw HttpError.badRequest("Ce type de fichier n’est pas accepté.");
        lock(connection, ownerId);
        String refusal = MediaRules.resourceQuotaRefusal(usage(connection, ownerId), size);
        if (refusal != null) throw HttpError.conflict(refusal);
        UUID id = UUID.randomUUID();
        String uploadPath = randomName(MediaRules.resourceExtension(mimeType));
        // Un PDF ou un son est servi tel que déposé ; une image est réencodée sous un autre nom.
        String objectPath = "image".equals(kind) ? randomName(MediaRules.resourceExtension(mimeType)) : uploadPath;
        try (var insert = connection.prepareStatement("""
                insert into media.teacher_files (id, owner_id, kind, declared_mime, declared_size, upload_path,
                    object_path, expires_at)
                values (?, ?, ?, ?, ?, ?, ?, now() + make_interval(mins => ?))
                """)) {
            insert.setObject(1, id);
            insert.setObject(2, ownerId);
            insert.setString(3, kind);
            insert.setString(4, mimeType);
            insert.setLong(5, size);
            insert.setString(6, uploadPath);
            insert.setString(7, objectPath);
            insert.setInt(8, UPLOAD_MINUTES);
            insert.executeUpdate();
        }
        return find(connection, id);
    }

    /** Verrou consultatif par professeur : les plafonds tiennent malgré des réservations simultanées. */
    static void lock(Connection connection, UUID ownerId) throws SQLException {
        try (var lock = connection.prepareStatement("select pg_advisory_xact_lock(hashtextextended(?, 0))")) {
            lock.setString(1, "media.teacher_files:" + ownerId);
            lock.executeQuery().close();
        }
    }

    /** Fichiers disponibles et dépôts en cours (non expirés) du professeur, dépôts des dernières 24 heures. */
    static MediaRules.ResourceUsage usage(Connection connection, UUID ownerId) throws SQLException {
        try (var query = connection.prepareStatement("""
                select count(*) filter (where status = 'available') as files,
                       coalesce(sum(size_bytes) filter (where status = 'available'), 0) as bytes,
                       count(*) filter (where status = 'pending' and expires_at > now()) as pending,
                       coalesce(sum(declared_size) filter (where status = 'pending' and expires_at > now()), 0)
                           as pending_bytes,
                       count(*) filter (where created_at > now() - interval '24 hours') as recent
                from media.teacher_files where owner_id = ?
                """)) {
            query.setObject(1, ownerId);
            try (var rows = query.executeQuery()) {
                rows.next();
                return new MediaRules.ResourceUsage(rows.getInt("files"), rows.getLong("bytes"), rows.getInt("pending"),
                        rows.getLong("pending_bytes"), rows.getInt("recent"));
            }
        }
    }

    TeacherFile find(UUID id) {
        return read("read teacher file", connection -> find(connection, id));
    }

    /** Nom définitif d'une image dont le type publié diffère de l'original (PNG trop lourd publié en JPEG). */
    void retarget(UUID id, String objectPath) {
        read("retarget teacher file", connection -> {
            try (var update = connection.prepareStatement("""
                    update media.teacher_files set object_path = ?
                    where id = ? and status = 'pending' and kind = 'image' and upload_path <> ?
                    """)) {
                update.setString(1, objectPath);
                update.setObject(2, id);
                update.setString(3, objectPath);
                if (update.executeUpdate() == 0) throw HttpError.conflict("Cet envoi est clos : déposez de nouveau le fichier.");
            }
            return null;
        });
    }

    /** Fichier contrôlé, disponible ; null si le dépôt a été clos entre-temps (expiration, effacement du compte). */
    TeacherFile accept(UUID id, String mimeType, long size, Integer width, Integer height) {
        return read("accept teacher file", connection -> accept(connection, id, mimeType, size, width, height));
    }

    static TeacherFile accept(Connection connection, UUID id, String mimeType, long size, Integer width, Integer height)
            throws SQLException {
        try (var update = connection.prepareStatement("""
                update media.teacher_files
                set status = 'available', mime_type = ?, size_bytes = ?, width = ?, height = ?, finalized_at = now()
                where id = ? and status = 'pending'
                """)) {
            update.setString(1, mimeType);
            update.setLong(2, size);
            update.setObject(3, width, java.sql.Types.INTEGER);
            update.setObject(4, height, java.sql.Types.INTEGER);
            update.setObject(5, id);
            if (update.executeUpdate() == 0) return null;
        }
        return find(connection, id);
    }

    /** Clôt un dépôt en attente : refusé (raison affichée) ou retiré (expiré). */
    void close(UUID id, String status, String reason) {
        read("close teacher file", connection -> {
            close(connection, id, status, reason);
            return null;
        });
    }

    static void close(Connection connection, UUID id, String status, String reason) throws SQLException {
        try (var update = connection.prepareStatement("""
                update media.teacher_files
                set status = ?, reason = left(?, 300), finalized_at = now(),
                    removed_at = case when ? = 'removed' then now() end
                where id = ? and status = 'pending'
                """)) {
            update.setString(1, status);
            update.setString(2, reason);
            update.setString(3, status);
            update.setObject(4, id);
            update.executeUpdate();
        }
    }

    List<TeacherFile> purgeable(UUID ownerId) {
        return transaction("list teacher files to purge", connection -> purgeable(connection, ownerId));
    }

    /**
     * Retire les dépôts abandonnés du professeur, puis renvoie ses fichiers refusés ou retirés dont les objets restent
     * à effacer, les plus anciens d'abord (les politiques Storage ne laissent effacer que son auteur).
     */
    static List<TeacherFile> purgeable(Connection connection, UUID ownerId) throws SQLException {
        try (var stale = connection.prepareStatement("""
                update media.teacher_files set status = 'removed', removed_at = now(), finalized_at = now(),
                    reason = 'Envoi non finalisé.'
                where owner_id = ? and status = 'pending' and expires_at < now() - interval '5 minutes'
                """)) {
            stale.setObject(1, ownerId);
            stale.executeUpdate();
        }
        List<TeacherFile> files = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select * from media.teacher_files
                where owner_id = ? and status in ('rejected', 'removed') and deleted_at is null
                order by coalesce(removed_at, finalized_at, created_at) limit ?
                """)) {
            query.setObject(1, ownerId);
            query.setInt(2, PURGE_BATCH);
            try (var rows = query.executeQuery()) {
                while (rows.next()) files.add(read(rows));
            }
        }
        return files;
    }

    void deleted(List<UUID> ids) {
        if (ids.isEmpty()) return;
        read("mark teacher files deleted", connection -> {
            try (var update = connection.prepareStatement("""
                    update media.teacher_files set deleted_at = now()
                    where id = any(?) and status in ('rejected', 'removed') and deleted_at is null
                    """)) {
                update.setArray(1, connection.createArrayOf("uuid", ids.toArray()));
                update.executeUpdate();
            }
            return null;
        });
    }

    /** Fichiers disponibles parmi les identifiants demandés. */
    List<TeacherFile> available(List<UUID> ids) {
        return read("list available teacher files", connection -> available(connection, ids));
    }

    static List<TeacherFile> available(Connection connection, List<UUID> ids) throws SQLException {
        List<TeacherFile> files = new ArrayList<>();
        try (var query = connection.prepareStatement(
                "select * from media.teacher_files where id = any(?) and status = 'available' order by created_at")) {
            query.setArray(1, connection.createArrayOf("uuid", ids.toArray()));
            try (var rows = query.executeQuery()) {
                while (rows.next()) files.add(read(rows));
            }
        }
        return files;
    }

    /**
     * École des fichiers d'une ressource partagée (EVO-126) : posée au partage, à la création ou à la modification d'une
     * ressource d'école, retirée (null) au retrait du partage ; un fichier d'école n'est plus effacé avec son auteur.
     * Renvoie le nombre de fichiers changés (les fichiers inconnus sont ignorés).
     */
    int markSchool(List<UUID> fileIds, UUID schoolId) {
        if (fileIds.isEmpty()) return 0;
        return read("mark school teacher files", connection -> {
            try (var update = connection.prepareStatement("""
                    update media.teacher_files set school_id = ?::uuid
                    where id = any(?) and school_id is distinct from ?::uuid and deleted_at is null
                    """)) {
                update.setObject(1, schoolId);
                update.setArray(2, connection.createArrayOf("uuid", fileIds.toArray()));
                update.setObject(3, schoolId);
                return update.executeUpdate();
            }
        });
    }

    /** Autorisations de lecture de 60 secondes : le temps de signer l'adresse de chaque fichier. */
    void grant(UUID actorId, List<UUID> fileIds) {
        if (fileIds.isEmpty()) return;
        read("grant teacher files", connection -> {
            grant(connection, actorId, fileIds);
            return null;
        });
    }

    static void grant(Connection connection, UUID actorId, List<UUID> fileIds) throws SQLException {
        try (var grant = connection.prepareStatement("""
                insert into media.teacher_file_grants (actor_id, file_id, expires_at)
                select ?, file_id, now() + interval '60 seconds' from unnest(?::uuid[]) as file_id
                on conflict (actor_id, file_id) do update set expires_at = excluded.expires_at
                """)) {
            grant.setObject(1, actorId);
            grant.setArray(2, connection.createArrayOf("uuid", fileIds.toArray()));
            grant.executeUpdate();
        }
    }

    /**
     * Purge générale des autorisations de lecture expirées depuis plus d'un jour (trois tables), au plus une fois
     * par heure et par instance ; un échec est journalisé sans gêner la lecture.
     */
    void purgeExpiredGrants() {
        long now = System.currentTimeMillis();
        long last = LAST_GRANT_PURGE.get();
        if (now - last < GRANT_PURGE_MILLIS || !LAST_GRANT_PURGE.compareAndSet(last, now)) return;
        try {
            read("purge expired grants", MediaErasure::purgeExpiredGrants);
        } catch (RuntimeException error) {
            LOG.warn("Expired read grants purge postponed");
        }
    }

    /** Nom du fichier publié avec l'extension de son type (même nom aléatoire). */
    static String withExtension(String objectPath, String mimeType) {
        String stem = objectPath.substring(0, objectPath.lastIndexOf('.'));
        return stem + "." + MediaRules.resourceExtension(mimeType);
    }

    static String randomName(String extension) {
        return UUID.randomUUID().toString().replace("-", "") + "." + extension;
    }

    static TeacherFile find(Connection connection, UUID id) throws SQLException {
        try (var query = connection.prepareStatement("select * from media.teacher_files where id = ?")) {
            query.setObject(1, id);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) throw HttpError.notFound("Fichier introuvable.");
                return read(rows);
            }
        }
    }

    static TeacherFile read(ResultSet rows) throws SQLException {
        return new TeacherFile(rows.getObject("id", UUID.class), rows.getObject("owner_id", UUID.class),
                rows.getString("kind"), rows.getString("declared_mime"), rows.getLong("declared_size"),
                rows.getString("upload_path"), rows.getString("object_path"), rows.getString("mime_type"),
                (Long) rows.getObject("size_bytes"), (Integer) rows.getObject("width"), (Integer) rows.getObject("height"),
                rows.getString("status"), rows.getString("reason"), rows.getObject("created_at", OffsetDateTime.class),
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
        return HttpError.unavailable("Les fichiers des ressources sont temporairement indisponibles.");
    }
}

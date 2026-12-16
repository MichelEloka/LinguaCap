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
 * Photos de profil (EVO-015) : dépôts réservés, photos réencodées, photo associée au profil de chaque compte et
 * fichiers à effacer. Les noms des fichiers sont aléatoires et sans lien avec le compte.
 */
@ApplicationScoped
class ProfilePhotoStore {
    private static final Logger LOG = Logger.getLogger(ProfilePhotoStore.class);
    static final String BUCKET = "linguacap-avatars";
    static final int UPLOAD_MINUTES = 30;
    /** Dépôts de photo par compte sur 24 heures glissantes. */
    static final int DAILY_UPLOADS = 10;
    private static final int MAX_PENDING = 3;
    /** Fichiers effacés par passage, pour garder chaque appel court. */
    static final int PURGE_BATCH = 10;

    @Inject AgroalDataSource dataSource;

    @FunctionalInterface
    interface Work<T> {
        T run(Connection connection) throws SQLException;
    }

    record Photo(UUID id, UUID ownerId, String uploadPath, String objectPath, String mimeType, long declaredSize,
                 Long sizeBytes, String status, String reason, OffsetDateTime expiresAt, OffsetDateTime attachedAt) {
        boolean expired() {
            return "pending".equals(status) && expiresAt.isBefore(OffsetDateTime.now());
        }

        boolean attached() {
            return "available".equals(status) && attachedAt != null;
        }
    }

    /** Résultat d'un changement de photo associée : la nouvelle (ou aucune) et les photos retirées à effacer. */
    record Change(Photo current, List<Photo> removed) {}

    /** Réserve deux noms aléatoires : l'original déposé par le navigateur et le fichier réencodé par Médias. */
    Photo reserve(UUID ownerId, String mimeType, long size) {
        return transaction("reserve profile photo", connection -> {
            // Verrou consultatif par compte : les plafonds tiennent malgré des réservations simultanées.
            try (var lock = connection.prepareStatement("select pg_advisory_xact_lock(hashtextextended(?, 0))")) {
                lock.setString(1, "media.profile_photos:" + ownerId);
                lock.executeQuery().close();
            }
            try (var count = connection.prepareStatement("""
                    select count(*) filter (where created_at > now() - interval '24 hours') as recent,
                           count(*) filter (where status = 'pending' and expires_at > now()) as pending
                    from media.profile_photos where owner_id = ?
                    """)) {
                count.setObject(1, ownerId);
                try (var rows = count.executeQuery()) {
                    rows.next();
                    if (rows.getInt("recent") >= DAILY_UPLOADS) {
                        throw HttpError.conflict("Vous avez déposé " + DAILY_UPLOADS
                                + " photos en 24 heures : réessayez demain.");
                    }
                    if (rows.getInt("pending") >= MAX_PENDING) {
                        throw HttpError.conflict("Trop de photos en attente : terminez ou attendez l’expiration des précédentes.");
                    }
                }
            }
            UUID id = UUID.randomUUID();
            try (var insert = connection.prepareStatement("""
                    insert into media.profile_photos (id, owner_id, upload_path, object_path, declared_mime, declared_size,
                        expires_at)
                    values (?, ?, ?, ?, ?, ?, now() + make_interval(mins => ?))
                    """)) {
                insert.setObject(1, id);
                insert.setObject(2, ownerId);
                insert.setString(3, randomName(MediaRules.photoExtension(mimeType)));
                insert.setString(4, randomName("jpg"));
                insert.setString(5, mimeType);
                insert.setLong(6, size);
                insert.setInt(7, UPLOAD_MINUTES);
                insert.executeUpdate();
            }
            return find(connection, id);
        });
    }

    Photo find(UUID id) {
        return read("read profile photo", connection -> find(connection, id));
    }

    /** Photo réencodée disponible ; null si le dépôt a été clos entre-temps (expiration, purge). */
    Photo accept(UUID id, long size) {
        return read("accept profile photo", connection -> {
            try (var update = connection.prepareStatement("""
                    update media.profile_photos set status = 'available', size_bytes = ?, finalized_at = now()
                    where id = ? and status = 'pending'
                    """)) {
                update.setLong(1, size);
                update.setObject(2, id);
                if (update.executeUpdate() == 0) return null;
            }
            return find(connection, id);
        });
    }

    /** Clôt un dépôt en attente : refusé (raison affichée) ou retiré (expiré). */
    void close(UUID id, String status, String reason) {
        read("close profile photo", connection -> {
            try (var update = connection.prepareStatement("""
                    update media.profile_photos
                    set status = ?, reason = ?, finalized_at = now(),
                        removed_at = case when ? = 'removed' then now() end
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
     * Associe la photo au profil de son propriétaire (photoId null : aucune photo). Les autres photos disponibles du
     * compte, associées ou non, sont retirées : leurs fichiers sont à effacer. Rejouer le même choix ne change rien.
     */
    Change setCurrent(UUID ownerId, UUID photoId) {
        return transaction("set profile photo", connection -> {
            List<Photo> photos = new ArrayList<>();
            try (var lock = connection.prepareStatement("""
                    select * from media.profile_photos where owner_id = ? and status in ('pending', 'available')
                    order by created_at for update
                    """)) {
                lock.setObject(1, ownerId);
                try (var rows = lock.executeQuery()) {
                    while (rows.next()) photos.add(read(rows));
                }
            }
            Photo chosen = null;
            if (photoId != null) {
                Photo requested = find(connection, photoId);
                if (!ownerId.equals(requested.ownerId())) throw HttpError.notFound("Photo introuvable.");
                if (!"available".equals(requested.status())) {
                    throw HttpError.conflict("pending".equals(requested.status())
                            ? "Cette photo n’est pas encore prête : terminez son envoi."
                            : "Cette photo n’est plus disponible : choisissez-en une autre.");
                }
                chosen = requested;
            }
            List<Photo> removed = new ArrayList<>();
            for (Photo photo : photos) {
                if (!"available".equals(photo.status()) || chosen != null && photo.id().equals(chosen.id())) continue;
                try (var update = connection.prepareStatement("""
                        update media.profile_photos set status = 'removed', removed_at = now(),
                            reason = case when attached_at is null then 'Photo non retenue.' else 'Photo remplacée ou retirée.' end
                        where id = ?
                        """)) {
                    update.setObject(1, photo.id());
                    update.executeUpdate();
                }
                removed.add(photo);
            }
            if (chosen != null && chosen.attachedAt() == null) {
                try (var update = connection.prepareStatement(
                        "update media.profile_photos set attached_at = now() where id = ?")) {
                    update.setObject(1, chosen.id());
                    update.executeUpdate();
                }
                chosen = find(connection, chosen.id());
            }
            return new Change(chosen, removed);
        });
    }

    /**
     * Logo d'une école (EVO-098) : la photo déposée par le professeur principal (uploaderId) devient la propriété de
     * l'école (owner_id = schoolId) et lui est associée ; l'ancien logo de l'école est retiré (fichiers à effacer).
     * Devenu celui de l'école, le logo n'est jamais confondu avec la photo de profil de la personne qui l'a déposé ni
     * effacé avec son compte. photoId null : l'école n'a plus de logo. Rejouer le même choix ne change rien.
     */
    Change setSchoolLogo(UUID uploaderId, UUID schoolId, UUID photoId) {
        return transaction("set school logo", connection -> {
            List<Photo> current = new ArrayList<>();
            try (var lock = connection.prepareStatement("""
                    select * from media.profile_photos where owner_id = ? and status = 'available' order by created_at for update
                    """)) {
                lock.setObject(1, schoolId);
                try (var rows = lock.executeQuery()) {
                    while (rows.next()) current.add(read(rows));
                }
            }
            Photo chosen = null;
            if (photoId != null) {
                Photo requested = find(connection, photoId);
                boolean already = schoolId.equals(requested.ownerId());
                if (!already && !uploaderId.equals(requested.ownerId())) throw HttpError.notFound("Image introuvable.");
                if (!"available".equals(requested.status())) {
                    throw HttpError.conflict("pending".equals(requested.status())
                            ? "Cette image n’est pas encore prête : terminez son envoi."
                            : "Cette image n’est plus disponible : choisissez-en une autre.");
                }
                if (!already && requested.attachedAt() != null) {
                    throw HttpError.conflict("Cette image est votre photo de profil : déposez une image pour le logo.");
                }
                chosen = requested;
            }
            List<Photo> removed = new ArrayList<>();
            for (Photo photo : current) {
                if (chosen != null && photo.id().equals(chosen.id())) continue;
                try (var update = connection.prepareStatement("""
                        update media.profile_photos set status = 'removed', removed_at = now(), reason = 'Logo remplacé ou retiré.'
                        where id = ?
                        """)) {
                    update.setObject(1, photo.id());
                    update.executeUpdate();
                }
                removed.add(photo);
            }
            if (chosen != null && (!schoolId.equals(chosen.ownerId()) || chosen.attachedAt() == null)) {
                try (var update = connection.prepareStatement(
                        "update media.profile_photos set owner_id = ?, attached_at = coalesce(attached_at, now()) where id = ?")) {
                    update.setObject(1, schoolId);
                    update.setObject(2, chosen.id());
                    update.executeUpdate();
                }
                chosen = find(connection, chosen.id());
            }
            return new Change(chosen, removed);
        });
    }

    /**
     * Retire les dépôts abandonnés et les photos jamais associées, puis renvoie des photos dont les fichiers restent à
     * effacer (refusées ou retirées), les plus anciennes d'abord.
     */
    List<Photo> purgeable() {
        return transaction("list profile photos to purge", connection -> {
            try (var stale = connection.prepareStatement("""
                    update media.profile_photos set status = 'removed', removed_at = now(),
                        reason = case when status = 'pending' then 'Envoi non finalisé.' else 'Photo jamais associée au profil.' end
                    where (status = 'pending' and expires_at < now() - interval '5 minutes')
                       or (status = 'available' and attached_at is null and finalized_at < now() - interval '1 day')
                    """)) {
                stale.executeUpdate();
            }
            List<Photo> photos = new ArrayList<>();
            try (var query = connection.prepareStatement("""
                    select * from media.profile_photos
                    where status in ('rejected', 'removed') and deleted_at is null
                    order by coalesce(removed_at, finalized_at, created_at) limit ?
                    """)) {
                query.setInt(1, PURGE_BATCH);
                try (var rows = query.executeQuery()) {
                    while (rows.next()) photos.add(read(rows));
                }
            }
            return photos;
        });
    }

    void deleted(List<UUID> ids) {
        if (ids.isEmpty()) return;
        read("mark profile photos deleted", connection -> {
            try (var update = connection.prepareStatement("""
                    update media.profile_photos set deleted_at = now()
                    where id = any(?) and status in ('rejected', 'removed') and deleted_at is null
                    """)) {
                update.setArray(1, connection.createArrayOf("uuid", ids.toArray()));
                update.executeUpdate();
            }
            return null;
        });
    }

    private static String randomName(String extension) {
        return UUID.randomUUID().toString().replace("-", "") + "." + extension;
    }

    private static Photo find(Connection connection, UUID id) throws SQLException {
        try (var query = connection.prepareStatement("select * from media.profile_photos where id = ?")) {
            query.setObject(1, id);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) throw HttpError.notFound("Photo introuvable.");
                return read(rows);
            }
        }
    }

    private static Photo read(ResultSet rows) throws SQLException {
        return new Photo(rows.getObject("id", UUID.class), rows.getObject("owner_id", UUID.class),
                rows.getString("upload_path"), rows.getString("object_path"), rows.getString("declared_mime"),
                rows.getLong("declared_size"), (Long) rows.getObject("size_bytes"), rows.getString("status"),
                rows.getString("reason"), rows.getObject("expires_at", OffsetDateTime.class),
                rows.getObject("attached_at", OffsetDateTime.class));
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
        return HttpError.unavailable("Les photos de profil sont temporairement indisponibles.");
    }
}

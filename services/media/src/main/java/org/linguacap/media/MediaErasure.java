package org.linguacap.media;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import io.agroal.api.AgroalDataSource;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.sql.Connection;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;

/**
 * Effacement d'un compte (EVO-049) et export de ses données (Q3), en routes internes pour Identités (secret interne,
 * jamais exposées par la passerelle). Sort des données de Médias :
 * <ul>
 *   <li>E : productions orales (linguacap-productions, chemins « &lt;compte&gt;/… »), photos de profil
 *   (linguacap-avatars), fichiers des ressources du professeur (linguacap-resources), pièces d'identité d'un suiveur
 *   (linguacap-identity-documents, EVO-102), pièces jointes de ses messages (linguacap-message-files, EVO-129) : lignes
 *   et objets ;</li>
 *   <li>E : autorisations de lecture du compte (storage_read_grants, production_read_grants, teacher_file_grants,
 *   identity_document_grants, message_file_grants)
 *   et celles posées sur ses fichiers, plus la purge générale des autorisations expirées depuis plus d'un jour ;</li>
 *   <li>G : médiathèque du catalogue (assets, asset_versions, uploads), dont l'auteur devient un identifiant orphelin ;
 *   fichiers des ressources d'une école (teacher_files.school_id posé, EVO-126), gardés avec leur ligne et leur objet
 *   pour les professeurs de l'école.</li>
 * </ul>
 * Déroulé : erasure ferme aussitôt les lignes du compte (plus aucun dépôt ni aucune lecture : politiques Storage) et
 * renvoie la liste exacte de ses objets ; Identités les efface avec sa clé d'administration (Médias n'en détient
 * aucune), puis confirm supprime les lignes. Chaque appel est idempotent : rejoué, erasure relist les objets restants
 * et confirm ne trouve plus rien. Les comptes rendus ne portent que des nombres et des chemins aléatoires.
 */
@Path("/v1/internal/media")
@Produces(MediaType.APPLICATION_JSON)
public class MediaErasure {
    private static final Logger LOG = Logger.getLogger(MediaErasure.class);
    /** Rôles des comptes effaçables ; le suiveur (EVO-022) a une photo de profil comme les autres. */
    static final Set<String> ROLES = Set.of("admin", "teacher", "learner", "staff", "follower");
    private static final String ERASED = "Compte supprimé.";
    /** Lignes par rubrique de l'export ; au-delà, l'export l'indique (truncated). */
    static final int EXPORT_LIMIT = 1000;

    @Inject Actor actor;
    @Inject AgroalDataSource dataSource;

    @FunctionalInterface
    interface Work<T> {
        T run(Connection connection) throws SQLException;
    }

    /** Ferme les lignes du compte et liste les objets Storage à effacer par Identités. */
    @POST
    @Path("/erasure")
    @Consumes(MediaType.APPLICATION_JSON)
    public Erasure erase(ErasureRequest request) {
        actor.id();
        UUID userId = userId(request);
        Erasure erasure = transaction("mark account files", connection -> mark(connection, userId));
        LOG.infof("Media erasure listed %d objects", erasure.objects().size());
        return erasure;
    }

    /**
     * Supprime les lignes du compte une fois ses objets effacés par Identités. 409 si un dépôt a été ouvert après la
     * liste (requête en vol au moment du blocage du compte) : l'effacement est alors relancé.
     */
    @POST
    @Path("/erasure/confirm")
    @Consumes(MediaType.APPLICATION_JSON)
    public Confirmation confirm(ErasureRequest request) {
        actor.id();
        UUID userId = userId(request);
        return transaction("erase account files", connection -> confirm(connection, userId));
    }

    /** Part de Médias dans l'export des données (Q3) : la liste des enregistrements et des fichiers, sans les fichiers. */
    @GET
    @Path("/personal-data")
    public Response personalData(@QueryParam("userId") UUID userId) {
        actor.id();
        if (userId == null) throw HttpError.badRequest("Compte requis.");
        PersonalData data = read("export account files", connection -> personalData(connection, userId));
        return Response.ok(data).header("Cache-Control", "no-store").build();
    }

    private static UUID userId(ErasureRequest request) {
        if (request == null || request.userId() == null) throw HttpError.badRequest("Compte requis.");
        if (request.role() != null && !ROLES.contains(request.role())) throw HttpError.badRequest("Rôle inconnu.");
        return request.userId();
    }

    /**
     * Ferme toutes les lignes ouvertes du compte : productions abandonnées (plus servies à Évaluations), photos et
     * fichiers retirés (plus de dépôt ni de lecture par les politiques Storage), autorisations de lecture effacées.
     * Renvoie tous les objets du compte encore présents ou possiblement présents dans Storage.
     */
    static Erasure mark(Connection connection, UUID userId) throws SQLException {
        lockOwner(connection, userId);
        Map<String, Integer> counts = new LinkedHashMap<>();
        int grants = update(connection, "delete from media.storage_read_grants where actor_id = ?", userId);
        grants += update(connection, """
                delete from media.production_read_grants
                where actor_id = ? or object_path in (select object_path from media.productions where owner_id = ?)
                """, userId, userId);
        grants += update(connection, """
                delete from media.teacher_file_grants
                where actor_id = ? or file_id in (select id from media.teacher_files where owner_id = ? and school_id is null)
                """, userId, userId);
        grants += update(connection, """
                delete from media.identity_document_grants
                where actor_id = ? or document_id in (select id from media.identity_documents where owner_id = ?)
                """, userId, userId);
        grants += update(connection, """
                delete from media.message_file_grants
                where actor_id = ? or file_id in (select id from media.message_files where owner_id = ?)
                """, userId, userId);
        update(connection, """
                update media.message_files
                set status = 'removed', reason = ?, removed_at = now()
                where owner_id = ? and status in ('pending', 'available')
                """, ERASED, userId);
        update(connection, """
                update media.productions
                set status = 'abandoned', reason = ?, finalized_at = coalesce(finalized_at, now())
                where owner_id = ? and status in ('pending', 'available')
                """, ERASED, userId);
        update(connection, """
                update media.profile_photos
                set status = 'removed', reason = ?, removed_at = now(), finalized_at = coalesce(finalized_at, now())
                where owner_id = ? and status in ('pending', 'available')
                """, ERASED, userId);
        update(connection, """
                update media.teacher_files
                set status = 'removed', reason = ?, removed_at = now(), finalized_at = coalesce(finalized_at, now())
                where owner_id = ? and school_id is null and status in ('pending', 'available')
                """, ERASED, userId);
        update(connection, """
                update media.identity_documents
                set status = 'removed', reason = ?, removed_at = now()
                where owner_id = ? and status in ('pending', 'received')
                """, ERASED, userId);
        counts.put("productions", count(connection, "select count(*) from media.productions where owner_id = ?", userId));
        counts.put("profilePhotos", count(connection, "select count(*) from media.profile_photos where owner_id = ?", userId));
        counts.put("teacherFiles", count(connection, "select count(*) from media.teacher_files where owner_id = ? and school_id is null", userId));
        counts.put("identityDocuments",
                count(connection, "select count(*) from media.identity_documents where owner_id = ?", userId));
        counts.put("messageFiles", count(connection, "select count(*) from media.message_files where owner_id = ?", userId));
        counts.put("readGrants", grants);
        counts.put("expiredGrants", purgeExpiredGrants(connection));
        List<StorageObject> objects = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select bucket, object_path as path from media.productions where owner_id = ?
                union
                select 'linguacap-avatars', path from media.profile_photos,
                    unnest(array[upload_path, object_path]) as path
                where owner_id = ? and deleted_at is null
                union
                select 'linguacap-resources', path from media.teacher_files,
                    unnest(array[upload_path, object_path]) as path
                where owner_id = ? and school_id is null and deleted_at is null
                union
                select 'linguacap-identity-documents', upload_path from media.identity_documents
                where owner_id = ? and erased_at is null
                union
                select 'linguacap-message-files', upload_path from media.message_files
                where owner_id = ? and erased_at is null
                order by 1, 2
                """)) {
            query.setObject(1, userId);
            query.setObject(2, userId);
            query.setObject(3, userId);
            query.setObject(4, userId);
            query.setObject(5, userId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) objects.add(new StorageObject(rows.getString("bucket"), rows.getString("path")));
            }
        }
        counts.put("objects", objects.size());
        return new Erasure(counts, objects);
    }

    /** Supprime les lignes fermées du compte et les autorisations posées sur ses fichiers. */
    static Confirmation confirm(Connection connection, UUID userId) throws SQLException {
        lockOwner(connection, userId);
        int open = count(connection, """
                select (select count(*) from media.productions where owner_id = ? and status in ('pending', 'available'))
                     + (select count(*) from media.profile_photos where owner_id = ? and status in ('pending', 'available'))
                     + (select count(*) from media.teacher_files where owner_id = ? and school_id is null and status in ('pending', 'available'))
                     + (select count(*) from media.identity_documents where owner_id = ? and status in ('pending', 'received'))
                     + (select count(*) from media.message_files where owner_id = ? and status in ('pending', 'available'))
                """, userId, userId, userId, userId, userId);
        if (open > 0) {
            throw HttpError.conflict("Des fichiers ont été déposés après la liste à effacer : relancez l’effacement.");
        }
        Map<String, Integer> counts = new LinkedHashMap<>();
        int grants = update(connection, """
                delete from media.production_read_grants
                where object_path in (select object_path from media.productions where owner_id = ?)
                """, userId);
        grants += update(connection, """
                delete from media.teacher_file_grants
                where file_id in (select id from media.teacher_files where owner_id = ? and school_id is null)
                """, userId);
        grants += update(connection, """
                delete from media.identity_document_grants
                where document_id in (select id from media.identity_documents where owner_id = ?)
                """, userId);
        grants += update(connection, """
                delete from media.message_file_grants
                where file_id in (select id from media.message_files where owner_id = ?)
                """, userId);
        counts.put("messageFiles", update(connection, "delete from media.message_files where owner_id = ?", userId));
        counts.put("productions", update(connection, "delete from media.productions where owner_id = ?", userId));
        counts.put("profilePhotos", update(connection, "delete from media.profile_photos where owner_id = ?", userId));
        counts.put("teacherFiles", update(connection, "delete from media.teacher_files where owner_id = ? and school_id is null", userId));
        counts.put("identityDocuments",
                update(connection, "delete from media.identity_documents where owner_id = ?", userId));
        counts.put("readGrants", grants);
        return new Confirmation(counts);
    }

    /** Enregistrements et fichiers du compte, sans les fichiers ni leurs chemins. */
    static PersonalData personalData(Connection connection, UUID userId) throws SQLException {
        boolean truncated = false;
        List<ProductionItem> productions = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select id, attempt_id, part_id, declared_mime, coalesce(size_bytes, declared_size) as size, status,
                       created_at
                from media.productions where owner_id = ? order by created_at desc, id limit ?
                """)) {
            query.setObject(1, userId);
            query.setInt(2, EXPORT_LIMIT + 1);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    productions.add(new ProductionItem(rows.getObject("id", UUID.class),
                            rows.getObject("attempt_id", UUID.class), rows.getString("part_id"),
                            rows.getString("declared_mime"), rows.getLong("size"), rows.getString("status"),
                            date(rows.getObject("created_at", OffsetDateTime.class))));
                }
            }
        }
        if (productions.size() > EXPORT_LIMIT) {
            truncated = true;
            productions.remove(EXPORT_LIMIT);
        }
        List<PhotoItem> photos = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select id, status, status = 'available' and attached_at is not null as is_current, created_at
                from media.profile_photos where owner_id = ? order by created_at desc, id limit ?
                """)) {
            query.setObject(1, userId);
            query.setInt(2, EXPORT_LIMIT + 1);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    photos.add(new PhotoItem(rows.getObject("id", UUID.class), rows.getString("status"),
                            rows.getBoolean("is_current"), date(rows.getObject("created_at", OffsetDateTime.class))));
                }
            }
        }
        if (photos.size() > EXPORT_LIMIT) {
            truncated = true;
            photos.remove(EXPORT_LIMIT);
        }
        List<FileItem> files = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select * from media.teacher_files where owner_id = ? order by created_at desc, id limit ?
                """)) {
            query.setObject(1, userId);
            query.setInt(2, EXPORT_LIMIT + 1);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    ResourceFileStore.TeacherFile file = ResourceFileStore.read(rows);
                    files.add(new FileItem(file.id(), file.kind(), file.servedMime(), file.size(), file.width(),
                            file.height(), file.status(), date(file.createdAt())));
                }
            }
        }
        if (files.size() > EXPORT_LIMIT) {
            truncated = true;
            files.remove(EXPORT_LIMIT);
        }
        List<UploadItem> uploads = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select asset_id, title, status, created_at from media.uploads
                where actor_id = ? order by created_at desc, id limit ?
                """)) {
            query.setObject(1, userId);
            query.setInt(2, EXPORT_LIMIT + 1);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    uploads.add(new UploadItem(rows.getString("asset_id"), rows.getString("title"),
                            rows.getString("status"), date(rows.getObject("created_at", OffsetDateTime.class))));
                }
            }
        }
        if (uploads.size() > EXPORT_LIMIT) {
            truncated = true;
            uploads.remove(EXPORT_LIMIT);
        }
        return new PersonalData(productions, photos, files, uploads, truncated);
    }

    /**
     * Purge générale des autorisations de lecture expirées depuis plus d'un jour (médiathèque, productions, fichiers
     * des ressources) ; renvoie le nombre de lignes supprimées.
     */
    static int purgeExpiredGrants(Connection connection) throws SQLException {
        int purged = 0;
        for (String table : List.of("storage_read_grants", "production_read_grants", "teacher_file_grants",
                "identity_document_grants", "message_file_grants")) {
            try (var delete = connection.prepareStatement(
                    "delete from media." + table + " where expires_at < now() - interval '1 day'")) {
                purged += delete.executeUpdate();
            }
        }
        return purged;
    }

    /** Mêmes verrous que les réservations de photos et de fichiers : aucun dépôt ne s'ouvre pendant l'effacement. */
    private static void lockOwner(Connection connection, UUID userId) throws SQLException {
        for (String scope : List.of("media.profile_photos:", "media.teacher_files:", "media.identity_documents:",
                "media.message_files:")) {
            try (var lock = connection.prepareStatement("select pg_advisory_xact_lock(hashtextextended(?, 0))")) {
                lock.setString(1, scope + userId);
                lock.executeQuery().close();
            }
        }
    }

    private static int update(Connection connection, String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) statement.setObject(index + 1, parameters[index]);
            return statement.executeUpdate();
        }
    }

    private static int count(Connection connection, String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            for (int index = 0; index < parameters.length; index++) statement.setObject(index + 1, parameters[index]);
            try (var rows = statement.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        }
    }

    private static String date(OffsetDateTime value) {
        return value == null ? null : value.toString();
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
        return HttpError.unavailable("L’effacement des fichiers est temporairement indisponible.");
    }

    /** role : celui du compte effacé (admin, teacher, learner, staff, follower), facultatif ; Médias efface tout compte de même. */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record ErasureRequest(UUID userId, String role) {}

    public record StorageObject(String bucket, String path) {}

    /**
     * counts : productions, profilePhotos, teacherFiles, identityDocuments, messageFiles (lignes du compte), readGrants,
     * expiredGrants, objects.
     */
    public record Erasure(Map<String, Integer> counts, List<StorageObject> objects) {}

    /** counts : productions, profilePhotos, teacherFiles, identityDocuments, readGrants (lignes supprimées). */
    public record Confirmation(Map<String, Integer> counts) {}

    public record ProductionItem(UUID id, UUID attemptId, String partId, String mimeType, long size, String status,
                                 String createdAt) {}

    public record PhotoItem(UUID id, String status, boolean current, String createdAt) {}

    public record FileItem(UUID id, String kind, String mimeType, long size, Integer width, Integer height,
                           String status, String createdAt) {}

    public record UploadItem(String assetId, String title, String status, String createdAt) {}

    public record PersonalData(List<ProductionItem> productions, List<PhotoItem> profilePhotos,
                               List<FileItem> resourceFiles, List<UploadItem> catalogueUploads, boolean truncated) {}
}

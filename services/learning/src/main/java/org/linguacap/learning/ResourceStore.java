package org.linguacap.learning;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.agroal.api.AgroalDataSource;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;

/**
 * Ressources du professeur (EVO-014, learning.teacher_resources) : bibliothèque personnelle de documents, images, sons
 * (fichiers chez Médias), liens et consignes. Apprentissage porte les références et décide qui lit : le propriétaire,
 * l'administration, l'élève qui a la ressource dans son parcours ou dans une proposition ouverte.
 * <p>
 * EVO-126 : une ressource peut appartenir à une école (school_id) ; chaque changement incrémente sa version et écrit une
 * entrée d'historique (learning.teacher_resource_revisions) avec l'auteur et le contenu du moment ; les noms des auteurs
 * sont figés à l'écriture (« Compte supprimé » après l'effacement).
 */
@ApplicationScoped
class ResourceStore {
    private static final Logger LOG = Logger.getLogger(ResourceStore.class);
    private static final ObjectMapper JSON = new ObjectMapper();
    /** Ressources actives au plus par professeur, et créations au plus par jour. */
    static final int MAX_ACTIVE = 200;
    static final int MAX_PER_DAY = 30;
    private static final String COLUMNS = """
            id, owner_id, language_id, level_code, kind, title, instructions, url, file_id, estimated_minutes, created_at,
            updated_at, archived_at, school_id, shared_at, shared_by, updated_by, version, author_name, updated_by_name
            """;

    @Inject AgroalDataSource dataSource;

    @FunctionalInterface
    interface Work<T> {
        T run(Connection connection) throws SQLException;
    }

    /**
     * Ressource ; schoolId : école qui la partage (null : personnelle) ; version : incrémentée à chaque changement ;
     * authorName, updatedByName : noms figés de l'auteur et du dernier à l'avoir modifiée.
     */
    record ResourceRow(UUID id, UUID ownerId, String languageId, String levelCode, String kind, String title,
                       String instructions, String url, UUID fileId, int estimatedMinutes, OffsetDateTime createdAt,
                       OffsetDateTime updatedAt, OffsetDateTime archivedAt, UUID schoolId, OffsetDateTime sharedAt,
                       UUID sharedBy, UUID updatedBy, int version, String authorName, String updatedByName) {
        /** Ressource personnelle (avant EVO-126). */
        ResourceRow(UUID id, UUID ownerId, String languageId, String levelCode, String kind, String title,
                    String instructions, String url, UUID fileId, int estimatedMinutes, OffsetDateTime createdAt,
                    OffsetDateTime updatedAt, OffsetDateTime archivedAt) {
            this(id, ownerId, languageId, levelCode, kind, title, instructions, url, fileId, estimatedMinutes, createdAt,
                    updatedAt, archivedAt, null, null, null, null, 1, null, null);
        }

        boolean archived() {
            return archivedAt != null;
        }

        boolean shared() {
            return schoolId != null;
        }
    }

    /** Contenu d'une ressource, contrôlé par ResourceResource. */
    record Draft(String kind, String title, String instructions, String url, UUID fileId, int estimatedMinutes,
                 String languageId, String levelCode) {}

    /** Auteur d'un changement : identifiant et nom affiché (figé dans l'historique). */
    record Editor(UUID id, String name) {}

    /** Entrée de l'historique : version, date, auteur, changement et contenu à ce moment. */
    record Revision(int version, OffsetDateTime editedAt, UUID editedBy, String editorName, String change, JsonNode snapshot) {}

    ResourceRow byId(UUID id) {
        return read("read resource", connection -> one(connection, id, false));
    }

    Map<UUID, ResourceRow> byIds(Collection<UUID> ids) {
        Map<UUID, ResourceRow> found = new LinkedHashMap<>();
        if (ids.isEmpty()) return found;
        return read("read resources", connection -> {
            try (var query = connection.prepareStatement("select " + COLUMNS
                    + " from learning.teacher_resources where id = any(?)")) {
                query.setArray(1, connection.createArrayOf("uuid", ids.toArray()));
                try (var rows = query.executeQuery()) {
                    while (rows.next()) {
                        ResourceRow row = row(rows);
                        found.put(row.id(), row);
                    }
                }
            }
            return found;
        });
    }

    /** Ressources d'un professeur, archivées comprises, des plus récentes aux plus anciennes (500 au plus). */
    List<ResourceRow> owned(UUID ownerId) {
        return list("owner_id = ?", ownerId);
    }

    /**
     * « Les miennes » (EVO-126) : ressources personnelles du professeur et ressources d'école qu'il a créées dans son
     * école actuelle (schoolId, ou null : aucune ressource d'école) ; l'auteur qui a quitté une école n'y a plus accès.
     */
    List<ResourceRow> mine(UUID ownerId, UUID schoolId) {
        return list("owner_id = ? and (school_id is null or school_id = ?::uuid)", ownerId, schoolId);
    }

    /** Ressources de l'école, archivées comprises, des plus récemment modifiées aux plus anciennes (500 au plus). */
    List<ResourceRow> school(UUID schoolId) {
        return list("school_id = ?", schoolId);
    }

    private List<ResourceRow> list(String condition, Object... values) {
        return read("list resources", connection -> {
            List<ResourceRow> rows = new ArrayList<>();
            try (var query = connection.prepareStatement("select " + COLUMNS + " from learning.teacher_resources where "
                    + condition + " order by archived_at is not null, updated_at desc, id limit 500")) {
                for (int index = 0; index < values.length; index++) query.setObject(index + 1, values[index]);
                try (var result = query.executeQuery()) {
                    while (result.next()) rows.add(row(result));
                }
            }
            return rows;
        });
    }

    /** Crée une ressource personnelle (compatibilité). */
    ResourceRow create(UUID ownerId, Draft draft, LocalDate today) {
        return create(new Editor(ownerId, null), draft, today, null, "created");
    }

    /**
     * Crée une ressource (de l'école schoolId, ou personnelle) : 200 actives au plus et 30 créations par jour (409),
     * comptées sous verrou du professeur ; version 1, historique « created » (ou « duplicated » pour une copie).
     */
    ResourceRow create(Editor author, Draft draft, LocalDate today, UUID schoolId, String change) {
        return transaction("create resource", connection -> {
            try (var lock = connection.prepareStatement("select pg_advisory_xact_lock(hashtextextended(?, 56))")) {
                lock.setString(1, author.id().toString());
                lock.execute();
            }
            try (var count = connection.prepareStatement("""
                    select count(*) filter (where archived_at is null), count(*) filter (where created_at >= ?)
                    from learning.teacher_resources where owner_id = ?
                    """)) {
                count.setObject(1, today.atStartOfDay(CourseRules.PILOT_ZONE).toOffsetDateTime());
                count.setObject(2, author.id());
                try (var rows = count.executeQuery()) {
                    rows.next();
                    if (rows.getInt(1) >= MAX_ACTIVE) {
                        throw HttpError.conflict("Vous avez déjà 200 ressources actives : archivez-en avant d’en créer.");
                    }
                    if (rows.getInt(2) >= MAX_PER_DAY) {
                        throw HttpError.conflict("Trente ressources ont déjà été créées aujourd’hui : reprenez demain.");
                    }
                }
            }
            UUID id;
            try (var insert = connection.prepareStatement("""
                    insert into learning.teacher_resources (owner_id, language_id, level_code, kind, title, instructions,
                        url, file_id, estimated_minutes, school_id, shared_at, shared_by, author_name)
                    values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?::uuid, case when ?::uuid is null then null else now() end,
                            case when ?::uuid is null then null else ?::uuid end, left(?, 160)) returning id
                    """)) {
                bind(insert, author.id(), draft);
                insert.setObject(10, schoolId);
                insert.setObject(11, schoolId);
                insert.setObject(12, schoolId);
                insert.setObject(13, author.id());
                insert.setString(14, author.name());
                try (var rows = insert.executeQuery()) {
                    rows.next();
                    id = rows.getObject(1, UUID.class);
                }
            }
            ResourceRow created = one(connection, id, false);
            revision(connection, created, author, change);
            return created;
        });
    }

    /** Modifie une ressource (compatibilité, sans auteur ni version). */
    ResourceRow update(UUID id, Draft draft) {
        return update(id, draft, null, null);
    }

    /**
     * Modifie une ressource non archivée (409 sinon) ; le genre ne change pas ; version lue (expectedVersion, non null)
     * comparée sous verrou (409 si un autre professeur l'a modifiée entre-temps) ; historique « edited ».
     */
    ResourceRow update(UUID id, Draft draft, Editor editor, Integer expectedVersion) {
        return transaction("update resource", connection -> {
            ResourceRow current = one(connection, id, true);
            if (current == null) throw HttpError.notFound("Ressource introuvable.");
            if (current.archived()) throw HttpError.conflict("Cette ressource est archivée.");
            if (!current.kind().equals(draft.kind())) {
                throw HttpError.conflict("Le genre d’une ressource ne change pas : créez-en une nouvelle.");
            }
            if (expectedVersion != null && expectedVersion != current.version()) {
                throw HttpError.conflict(SchoolResourceRules.STALE);
            }
            try (var update = connection.prepareStatement("""
                    update learning.teacher_resources set language_id = ?, level_code = ?, title = ?, instructions = ?,
                        url = ?, file_id = ?, estimated_minutes = ?, updated_at = now(), version = version + 1,
                        updated_by = coalesce(?::uuid, updated_by),
                        updated_by_name = case when ?::uuid is null then updated_by_name else left(?, 160) end
                    where id = ?
                    """)) {
                update.setString(1, draft.languageId());
                update.setString(2, draft.levelCode());
                update.setString(3, draft.title());
                update.setString(4, draft.instructions());
                update.setString(5, draft.url());
                update.setObject(6, draft.fileId());
                update.setInt(7, draft.estimatedMinutes());
                update.setObject(8, editor == null ? null : editor.id());
                update.setObject(9, editor == null ? null : editor.id());
                update.setString(10, editor == null ? null : editor.name());
                update.setObject(11, id);
                update.executeUpdate();
            }
            ResourceRow updated = one(connection, id, false);
            revision(connection, updated, editor == null ? new Editor(current.ownerId(), current.authorName()) : editor, "edited");
            return updated;
        });
    }

    /** Archive une ressource (compatibilité). */
    ResourceRow archive(UUID id) {
        return archive(id, null);
    }

    /** Archive une ressource (sans effet si elle l'est déjà) : elle reste lisible là où elle est déjà placée. */
    ResourceRow archive(UUID id, Editor editor) {
        return transaction("archive resource", connection -> {
            ResourceRow current = one(connection, id, true);
            if (current == null) throw HttpError.notFound("Ressource introuvable.");
            if (current.archived()) return current;
            try (var update = connection.prepareStatement("""
                    update learning.teacher_resources set archived_at = now(), updated_at = now(), version = version + 1
                    where id = ? and archived_at is null
                    """)) {
                update.setObject(1, id);
                update.executeUpdate();
            }
            ResourceRow archived = one(connection, id, false);
            revision(connection, archived, editor == null ? new Editor(current.ownerId(), current.authorName()) : editor,
                    "archived");
            return archived;
        });
    }

    /**
     * Partage avec l'école schoolId (shared) ou retrait du partage (schoolId null, unshared) ; sans effet si rien ne
     * change ; version incrémentée et historique.
     */
    ResourceRow share(UUID id, UUID schoolId, Editor editor) {
        return transaction(schoolId == null ? "unshare resource" : "share resource", connection -> {
            ResourceRow current = one(connection, id, true);
            if (current == null) throw HttpError.notFound("Ressource introuvable.");
            if (java.util.Objects.equals(current.schoolId(), schoolId)) return current;
            try (var update = connection.prepareStatement("""
                    update learning.teacher_resources
                    set school_id = ?::uuid, shared_at = case when ?::uuid is null then null else now() end,
                        shared_by = case when ?::uuid is null then null else ?::uuid end, updated_at = now(),
                        version = version + 1
                    where id = ?
                    """)) {
                update.setObject(1, schoolId);
                update.setObject(2, schoolId);
                update.setObject(3, schoolId);
                update.setObject(4, editor.id());
                update.setObject(5, id);
                update.executeUpdate();
            }
            ResourceRow changed = one(connection, id, false);
            revision(connection, changed, editor, schoolId == null ? "unshared" : "shared");
            return changed;
        });
    }

    /** Historique d'une ressource, du plus récent au plus ancien (200 au plus). */
    List<Revision> history(UUID resourceId) {
        return read("read resource history", connection -> {
            List<Revision> revisions = new ArrayList<>();
            try (var query = connection.prepareStatement("""
                    select version, edited_at, edited_by, editor_name, change, snapshot::text
                    from learning.teacher_resource_revisions where resource_id = ? order by version desc limit 200
                    """)) {
                query.setObject(1, resourceId);
                try (var rows = query.executeQuery()) {
                    while (rows.next()) {
                        revisions.add(new Revision(rows.getInt("version"), rows.getObject("edited_at", OffsetDateTime.class),
                                rows.getObject("edited_by", UUID.class), rows.getString("editor_name"),
                                rows.getString("change"), parse(rows.getString(6))));
                    }
                }
            }
            return revisions;
        });
    }

    /** Entrée d'historique de la version courante de la ressource (dans la transaction ouverte). */
    private static void revision(Connection connection, ResourceRow row, Editor editor, String change) throws SQLException {
        try (var insert = connection.prepareStatement("""
                insert into learning.teacher_resource_revisions (resource_id, version, edited_by, editor_name, change, snapshot)
                values (?, ?, ?, left(?, 160), ?, ?::jsonb) on conflict (resource_id, version) do nothing
                """)) {
            insert.setObject(1, row.id());
            insert.setInt(2, row.version());
            insert.setObject(3, editor.id());
            insert.setString(4, editor.name());
            insert.setString(5, change);
            insert.setString(6, snapshot(row).toString());
            insert.executeUpdate();
        }
    }

    /** Contenu suivi par l'historique : genre, titre, consigne, lien, fichier, niveau, minutes. */
    static ObjectNode snapshot(ResourceRow row) {
        ObjectNode snapshot = JSON.createObjectNode();
        snapshot.put("kind", row.kind());
        snapshot.put("title", row.title());
        snapshot.put("instructions", row.instructions());
        snapshot.put("url", row.url());
        snapshot.put("fileId", row.fileId() == null ? null : row.fileId().toString());
        snapshot.put("levelCode", row.levelCode());
        snapshot.put("estimatedMinutes", row.estimatedMinutes());
        return snapshot;
    }

    private static JsonNode parse(String text) {
        try {
            return text == null ? JSON.createObjectNode() : JSON.readTree(text);
        } catch (JsonProcessingException error) {
            return JSON.createObjectNode();
        }
    }

    /**
     * L'élève a la ressource dans son parcours (ajout actif, ou activité d'une de ses séances, même remplacée) ou dans
     * une proposition ouverte.
     */
    boolean learnerHas(UUID resourceId, UUID learnerId) {
        return read("check resource access", connection -> {
            try (var query = connection.prepareStatement("""
                    select exists (select 1 from learning.path_additions a join learning.paths p on p.id = a.path_id
                                   where a.resource_id = ? and p.learner_id = ? and a.removed_at is null)
                        or exists (select 1 from learning.session_activities sa
                                   join learning.sessions s on s.id = sa.session_id
                                   where sa.resource_id = ? and s.learner_id = ?)
                        or exists (select 1 from learning.course_recommendations r
                                   where r.resource_id = ? and r.learner_id = ? and r.done_at is null
                                     and r.dismissed_at is null)
                    """)) {
                for (int index = 0; index < 3; index++) {
                    query.setObject(index * 2 + 1, resourceId);
                    query.setObject(index * 2 + 2, learnerId);
                }
                try (var rows = query.executeQuery()) {
                    rows.next();
                    return rows.getBoolean(1);
                }
            }
        });
    }

    private static void bind(java.sql.PreparedStatement insert, UUID ownerId, Draft draft) throws SQLException {
        insert.setObject(1, ownerId);
        insert.setString(2, draft.languageId());
        insert.setString(3, draft.levelCode());
        insert.setString(4, draft.kind());
        insert.setString(5, draft.title());
        insert.setString(6, draft.instructions());
        insert.setString(7, draft.url());
        insert.setObject(8, draft.fileId());
        insert.setInt(9, draft.estimatedMinutes());
    }

    private static ResourceRow one(Connection connection, UUID id, boolean forUpdate) throws SQLException {
        try (var query = connection.prepareStatement("select " + COLUMNS + " from learning.teacher_resources where id = ?"
                + (forUpdate ? " for update" : ""))) {
            query.setObject(1, id);
            try (var rows = query.executeQuery()) {
                return rows.next() ? row(rows) : null;
            }
        }
    }

    private static ResourceRow row(ResultSet rows) throws SQLException {
        return new ResourceRow(rows.getObject("id", UUID.class), rows.getObject("owner_id", UUID.class),
                rows.getString("language_id"), rows.getString("level_code"), rows.getString("kind"),
                rows.getString("title"), rows.getString("instructions"), rows.getString("url"),
                rows.getObject("file_id", UUID.class), rows.getInt("estimated_minutes"),
                rows.getObject("created_at", OffsetDateTime.class), rows.getObject("updated_at", OffsetDateTime.class),
                rows.getObject("archived_at", OffsetDateTime.class), rows.getObject("school_id", UUID.class),
                rows.getObject("shared_at", OffsetDateTime.class), rows.getObject("shared_by", UUID.class),
                rows.getObject("updated_by", UUID.class), rows.getInt("version"), rows.getString("author_name"),
                rows.getString("updated_by_name"));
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
        LOG.errorf("Learning database operation '%s' failed (SQLSTATE %s)", operation, error.getSQLState());
        return HttpError.unavailable("Les ressources sont temporairement indisponibles.");
    }
}

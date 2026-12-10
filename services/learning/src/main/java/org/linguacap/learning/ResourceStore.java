package org.linguacap.learning;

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
 */
@ApplicationScoped
class ResourceStore {
    private static final Logger LOG = Logger.getLogger(ResourceStore.class);
    /** Ressources actives au plus par professeur, et créations au plus par jour. */
    static final int MAX_ACTIVE = 200;
    static final int MAX_PER_DAY = 30;
    private static final String COLUMNS = """
            id, owner_id, language_id, level_code, kind, title, instructions, url, file_id, estimated_minutes, created_at,
            updated_at, archived_at
            """;

    @Inject AgroalDataSource dataSource;

    @FunctionalInterface
    interface Work<T> {
        T run(Connection connection) throws SQLException;
    }

    record ResourceRow(UUID id, UUID ownerId, String languageId, String levelCode, String kind, String title,
                       String instructions, String url, UUID fileId, int estimatedMinutes, OffsetDateTime createdAt,
                       OffsetDateTime updatedAt, OffsetDateTime archivedAt) {
        boolean archived() {
            return archivedAt != null;
        }
    }

    /** Contenu d'une ressource, contrôlé par ResourceResource. */
    record Draft(String kind, String title, String instructions, String url, UUID fileId, int estimatedMinutes,
                 String languageId, String levelCode) {}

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
        return read("list resources", connection -> {
            List<ResourceRow> rows = new ArrayList<>();
            try (var query = connection.prepareStatement("select " + COLUMNS + """
                     from learning.teacher_resources where owner_id = ?
                    order by archived_at is not null, created_at desc, id limit 500
                    """)) {
                query.setObject(1, ownerId);
                try (var result = query.executeQuery()) {
                    while (result.next()) rows.add(row(result));
                }
            }
            return rows;
        });
    }

    /** Crée une ressource : 200 actives au plus et 30 créations par jour (409), comptées sous verrou du professeur. */
    ResourceRow create(UUID ownerId, Draft draft, LocalDate today) {
        return transaction("create resource", connection -> {
            try (var lock = connection.prepareStatement("select pg_advisory_xact_lock(hashtextextended(?, 56))")) {
                lock.setString(1, ownerId.toString());
                lock.execute();
            }
            try (var count = connection.prepareStatement("""
                    select count(*) filter (where archived_at is null), count(*) filter (where created_at >= ?)
                    from learning.teacher_resources where owner_id = ?
                    """)) {
                count.setObject(1, today.atStartOfDay(CourseRules.PILOT_ZONE).toOffsetDateTime());
                count.setObject(2, ownerId);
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
                        url, file_id, estimated_minutes)
                    values (?, ?, ?, ?, ?, ?, ?, ?, ?) returning id
                    """)) {
                bind(insert, ownerId, draft);
                try (var rows = insert.executeQuery()) {
                    rows.next();
                    id = rows.getObject(1, UUID.class);
                }
            }
            return one(connection, id, false);
        });
    }

    /** Modifie une ressource non archivée (409 sinon) ; le genre ne change pas. */
    ResourceRow update(UUID id, Draft draft) {
        return transaction("update resource", connection -> {
            ResourceRow current = one(connection, id, true);
            if (current == null) throw HttpError.notFound("Ressource introuvable.");
            if (current.archived()) throw HttpError.conflict("Cette ressource est archivée.");
            if (!current.kind().equals(draft.kind())) {
                throw HttpError.conflict("Le genre d’une ressource ne change pas : créez-en une nouvelle.");
            }
            try (var update = connection.prepareStatement("""
                    update learning.teacher_resources set language_id = ?, level_code = ?, title = ?, instructions = ?,
                        url = ?, file_id = ?, estimated_minutes = ?, updated_at = now()
                    where id = ?
                    """)) {
                update.setString(1, draft.languageId());
                update.setString(2, draft.levelCode());
                update.setString(3, draft.title());
                update.setString(4, draft.instructions());
                update.setString(5, draft.url());
                update.setObject(6, draft.fileId());
                update.setInt(7, draft.estimatedMinutes());
                update.setObject(8, id);
                update.executeUpdate();
            }
            return one(connection, id, false);
        });
    }

    /** Archive une ressource (sans effet si elle l'est déjà) : elle reste lisible là où elle est déjà placée. */
    ResourceRow archive(UUID id) {
        return transaction("archive resource", connection -> {
            try (var update = connection.prepareStatement("""
                    update learning.teacher_resources set archived_at = now(), updated_at = now()
                    where id = ? and archived_at is null
                    """)) {
                update.setObject(1, id);
                update.executeUpdate();
            }
            return one(connection, id, false);
        });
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
                rows.getObject("archived_at", OffsetDateTime.class));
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

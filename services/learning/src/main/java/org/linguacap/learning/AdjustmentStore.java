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
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.linguacap.common.HttpError;

/**
 * Modifications du professeur (EVO-014) dans learning.path_adjustments : exceptions de jour, déplacements, retraits,
 * nouveaux ordres et notes. Chaque écriture se fait sous le verrou du parcours : une nouvelle modification d'une même
 * activité (ou d'une même date posée directement) remplace l'ancienne, et le débit de 50 modifications par parcours et
 * par jour est compté sans course.
 */
@ApplicationScoped
class AdjustmentStore {
    private static final String COLUMNS = """
            id, path_id, step_id, kind, day, sessions, minutes, delta, activity_id, module_id, before_activity_id,
            group_id, note, created_by, created_at, cancelled_at, cancelled_by
            """;

    @Inject AgroalDataSource dataSource;
    @Inject PathStore paths;
    @Inject LearningEvents events;

    record AdjustmentRow(UUID id, UUID pathId, UUID stepId, String kind, LocalDate day, Integer sessions, Integer minutes,
                         Integer delta, String activityId, String moduleId, String beforeActivityId, UUID groupId,
                         String note, UUID createdBy, OffsetDateTime createdAt, OffsetDateTime cancelledAt,
                         UUID cancelledBy) {
        boolean active() {
            return cancelledAt == null;
        }

        AdjustmentRules.DayRow dayRow() {
            return new AdjustmentRules.DayRow(id, day, sessions == null ? 0 : sessions, minutes, delta, groupId, createdAt);
        }
    }

    /** Ligne à créer ; stepId null pour une exception de jour. */
    record NewAdjustment(UUID stepId, String kind, LocalDate day, Integer sessions, Integer minutes, Integer delta,
                         String activityId, String moduleId, String beforeActivityId, String note) {}

    /** Contenu de l'événement learning.path_adjusted (sans la note). */
    record Announce(String kind, LocalDate date, LocalDate toDate, String activityId, String moduleId) {}

    /** Note active d'une activité, pour la séance de l'élève. */
    record NoteRow(String activityId, String text, UUID createdBy, OffsetDateTime createdAt) {}

    /** Modifications actives d'un parcours, dans l'ordre de création. */
    List<AdjustmentRow> active(UUID pathId) {
        return paths.read("read adjustments", connection -> list(connection,
                "where path_id = ? and cancelled_at is null order by created_at, id", pathId));
    }

    /** Modifications d'un parcours, actives et annulées, des plus récentes aux plus anciennes (300 au plus). */
    List<AdjustmentRow> recent(UUID pathId) {
        return paths.read("read adjustments", connection -> list(connection,
                "where path_id = ? order by created_at desc, id limit 300", pathId));
    }

    AdjustmentRow byId(UUID id) {
        return paths.read("read adjustment", connection -> {
            List<AdjustmentRow> rows = list(connection, "where id = ?", id);
            return rows.isEmpty() ? null : rows.get(0);
        });
    }

    /**
     * Enregistre une modification (une ligne, ou les deux moitiés liées d'un déplacement) : le parcours doit être en
     * cours et non en pause ; 50 modifications au plus par jour ; 20 retraits au plus par niveau ; la modification
     * précédente de la même activité (ou l'exception posée directement à la même date) est remplacée. Les exceptions
     * de jour passées depuis plus de 90 jours sont purgées. Émet learning.path_adjusted.
     */
    List<AdjustmentRow> create(UUID pathId, List<NewAdjustment> rows, UUID by, Announce announce, LocalDate today) {
        return paths.transaction("create adjustment", connection -> {
            PathStore.PathRow path = paths.lock(connection, pathId);
            checkOpen(path);
            purge(connection, pathId, today);
            try (var count = connection.prepareStatement("""
                    select count(distinct coalesce(group_id, id)) from learning.path_adjustments
                    where path_id = ? and created_at >= ?
                    """)) {
                count.setObject(1, pathId);
                count.setObject(2, today.atStartOfDay(CourseRules.PILOT_ZONE).toOffsetDateTime());
                try (var result = count.executeQuery()) {
                    result.next();
                    if (result.getInt(1) >= AdjustmentRules.MAX_PER_DAY) {
                        throw HttpError.conflict("Ce parcours a déjà reçu 50 modifications aujourd’hui : reprenez demain.");
                    }
                }
            }
            UUID groupId = rows.size() > 1 ? UUID.randomUUID() : null;
            List<UUID> ids = new ArrayList<>();
            for (NewAdjustment row : rows) {
                replacePrevious(connection, pathId, row, groupId, by);
                if ("skip".equals(row.kind())) checkSkipLimit(connection, row.stepId());
                ids.add(insert(connection, pathId, row, groupId, by));
            }
            events.adjusted(connection, pathId, ids, announce);
            List<AdjustmentRow> created = new ArrayList<>();
            for (UUID id : ids) created.addAll(list(connection, "where id = ?", id));
            return created;
        });
    }

    /**
     * Annule une modification ; les deux moitiés d'un déplacement s'annulent ensemble. 404 hors du parcours, 409 si elle
     * l'est déjà ou si le parcours n'est plus modifiable. Renvoie les lignes annulées.
     */
    List<AdjustmentRow> cancel(UUID pathId, UUID adjustmentId, UUID by) {
        return paths.transaction("cancel adjustment", connection -> {
            PathStore.PathRow path = paths.lock(connection, pathId);
            List<AdjustmentRow> found = list(connection, "where id = ?", adjustmentId);
            if (found.isEmpty() || !found.get(0).pathId().equals(pathId)) {
                throw HttpError.notFound("Modification introuvable.");
            }
            AdjustmentRow row = found.get(0);
            if (!row.active()) throw HttpError.conflict("Cette modification est déjà annulée.");
            checkOpen(path);
            List<AdjustmentRow> cancelled = new ArrayList<>();
            try (var update = connection.prepareStatement("update learning.path_adjustments"
                    + " set cancelled_at = now(), cancelled_by = ?"
                    + " where path_id = ? and cancelled_at is null and (id = ? or group_id is not null and group_id = ?)"
                    + " returning " + COLUMNS)) {
                update.setObject(1, by);
                update.setObject(2, pathId);
                update.setObject(3, adjustmentId);
                update.setObject(4, row.groupId());
                try (var rows = update.executeQuery()) {
                    while (rows.next()) cancelled.add(row(rows));
                }
            }
            // Annulation par l'équipe (EVO-098) : visible dans le journal « qui a fait quoi ».
            events.adjustmentCancelled(connection, pathId, cancelled);
            return cancelled;
        });
    }

    /** Notes actives du parcours d'une inscription, par activité (lues à l'affichage d'une séance). */
    Map<String, NoteRow> notes(UUID enrollmentId) {
        return paths.read("read notes", connection -> {
            Map<String, NoteRow> notes = new LinkedHashMap<>();
            try (var query = connection.prepareStatement("""
                    select a.activity_id, a.note, a.created_by, a.created_at
                    from learning.path_adjustments a join learning.path_steps s on s.path_id = a.path_id
                    where s.enrollment_id = ? and a.step_id = s.id and a.kind = 'note' and a.cancelled_at is null
                      and a.note <> ''
                    """)) {
                query.setObject(1, enrollmentId);
                try (var rows = query.executeQuery()) {
                    while (rows.next()) {
                        notes.put(rows.getString("activity_id"), new NoteRow(rows.getString("activity_id"),
                                rows.getString("note"), rows.getObject("created_by", UUID.class),
                                rows.getObject("created_at", OffsetDateTime.class)));
                    }
                }
            }
            return notes;
        });
    }

    private static void checkOpen(PathStore.PathRow path) {
        if (!"active".equals(path.status())) throw HttpError.conflict("Ce parcours n’est plus en cours.");
        if (path.pausedAt() != null) throw HttpError.conflict("Reprenez d’abord le parcours.");
    }

    private static void purge(Connection connection, UUID pathId, LocalDate today) throws SQLException {
        try (var delete = connection.prepareStatement(
                "delete from learning.path_adjustments where path_id = ? and kind = 'day' and day < ?")) {
            delete.setObject(1, pathId);
            delete.setObject(2, today.minusDays(AdjustmentRules.PURGE_DAYS));
            delete.executeUpdate();
        }
    }

    private static void checkSkipLimit(Connection connection, UUID stepId) throws SQLException {
        try (var count = connection.prepareStatement("""
                select count(*) from learning.path_adjustments where step_id = ? and kind = 'skip' and cancelled_at is null
                """)) {
            count.setObject(1, stepId);
            try (var rows = count.executeQuery()) {
                rows.next();
                if (rows.getInt(1) >= AdjustmentRules.MAX_SKIPS_PER_LEVEL) {
                    throw HttpError.conflict("Vingt activités sont déjà retirées de ce niveau : annulez un retrait d’abord.");
                }
            }
        }
    }

    /** Une activité ne porte qu'un retrait, un ordre et une note actifs ; une date, une exception posée directement. */
    private static void replacePrevious(Connection connection, UUID pathId, NewAdjustment row, UUID groupId, UUID by)
            throws SQLException {
        if ("day".equals(row.kind())) {
            if (groupId != null) return;
            try (var update = connection.prepareStatement("""
                    update learning.path_adjustments set cancelled_at = now(), cancelled_by = ?
                    where path_id = ? and kind = 'day' and group_id is null and day = ? and cancelled_at is null
                    """)) {
                update.setObject(1, by);
                update.setObject(2, pathId);
                update.setObject(3, row.day());
                update.executeUpdate();
            }
            return;
        }
        try (var update = connection.prepareStatement("""
                update learning.path_adjustments set cancelled_at = now(), cancelled_by = ?
                where path_id = ? and kind = ? and coalesce(activity_id, module_id) = ? and cancelled_at is null
                """)) {
            update.setObject(1, by);
            update.setObject(2, pathId);
            update.setString(3, row.kind());
            update.setString(4, row.activityId() != null ? row.activityId() : row.moduleId());
            update.executeUpdate();
        }
    }

    private static UUID insert(Connection connection, UUID pathId, NewAdjustment row, UUID groupId, UUID by)
            throws SQLException {
        try (var insert = connection.prepareStatement("""
                insert into learning.path_adjustments (path_id, step_id, kind, day, sessions, minutes, delta, activity_id,
                    module_id, before_activity_id, group_id, note, created_by, created_at)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, clock_timestamp()) returning id
                """)) {
            insert.setObject(1, pathId);
            insert.setObject(2, row.stepId());
            insert.setString(3, row.kind());
            insert.setObject(4, row.day());
            insert.setObject(5, row.sessions());
            insert.setObject(6, row.minutes());
            insert.setObject(7, row.delta());
            insert.setString(8, row.activityId());
            insert.setString(9, row.moduleId());
            insert.setString(10, row.beforeActivityId());
            insert.setObject(11, row.delta() == null ? null : groupId);
            insert.setString(12, row.note());
            insert.setObject(13, by);
            try (var rows = insert.executeQuery()) {
                rows.next();
                return rows.getObject(1, UUID.class);
            }
        }
    }

    private static List<AdjustmentRow> list(Connection connection, String where, UUID parameter) throws SQLException {
        List<AdjustmentRow> rows = new ArrayList<>();
        try (var query = connection.prepareStatement("select " + COLUMNS + " from learning.path_adjustments " + where)) {
            query.setObject(1, parameter);
            try (var result = query.executeQuery()) {
                while (result.next()) rows.add(row(result));
            }
        }
        return rows;
    }

    private static AdjustmentRow row(ResultSet rows) throws SQLException {
        return new AdjustmentRow(rows.getObject("id", UUID.class), rows.getObject("path_id", UUID.class),
                rows.getObject("step_id", UUID.class), rows.getString("kind"), rows.getObject("day", LocalDate.class),
                (Integer) rows.getObject("sessions"), (Integer) rows.getObject("minutes"), (Integer) rows.getObject("delta"),
                rows.getString("activity_id"), rows.getString("module_id"), rows.getString("before_activity_id"),
                rows.getObject("group_id", UUID.class), rows.getString("note"), rows.getObject("created_by", UUID.class),
                rows.getObject("created_at", OffsetDateTime.class), rows.getObject("cancelled_at", OffsetDateTime.class),
                rows.getObject("cancelled_by", UUID.class));
    }
}

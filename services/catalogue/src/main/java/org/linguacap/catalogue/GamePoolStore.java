package org.linguacap.catalogue;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.sql.Connection;
import java.sql.SQLException;
import java.sql.Savepoint;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.catalogue.GamePoolBuilder.Counts;
import org.linguacap.catalogue.GamePoolBuilder.Pool;
import org.linguacap.catalogue.GamePoolBuilder.SourceModule;
import org.linguacap.catalogue.GamePoolBuilder.SourceOrder;
import org.linguacap.catalogue.QuestionSpecs.Spec;
import org.linguacap.catalogue.VersionDocument.VocabularyEntry;
import org.linguacap.common.Cefr;

/**
 * Réservoirs des jeux (EVO-157) en base : construits à la publication d'un cours (sans jamais bloquer la publication),
 * reconstruits à la lecture quand ils manquent ou datent d'un format plus ancien. Seul un cours publié ou retiré a un
 * réservoir (jamais un brouillon ni une banque).
 */
final class GamePoolStore {
    private static final Logger LOG = Logger.getLogger(GamePoolStore.class);

    private GamePoolStore() {}

    /** Cours publié ou retiré : niveau (identifiant, code) et langue ; null sinon. */
    record Course(UUID versionId, String levelId, String levelCode, String languageId) {}

    /** Résumé d'un réservoir (administration). */
    public record Summary(String levelCode, UUID versionId, String builtAt, Counts counts) {}

    /** Construit (ou reconstruit) le réservoir d'un cours publié, dans la transaction de la publication. */
    static void rebuildOnPublish(Connection connection, ObjectMapper json, UUID versionId) {
        Savepoint savepoint = null;
        try {
            savepoint = connection.setSavepoint();
            Course course = course(connection, versionId);
            if (course != null) save(connection, json, course, build(connection, json, course));
            connection.releaseSavepoint(savepoint);
        } catch (SQLException | JsonProcessingException | RuntimeException error) {
            // Le réservoir se reconstruit à la première lecture : la publication du cours n'échoue jamais pour lui.
            LOG.warnf("Réservoir des jeux non construit à la publication de %s : %s", versionId, error.getMessage());
            if (savepoint != null) {
                try {
                    connection.rollback(savepoint);
                } catch (SQLException ignored) {
                    // La transaction de la publication signale elle-même une connexion perdue.
                }
            }
        }
    }

    /** Cours publié de la langue et du niveau (le plus récent), null s'il n'y en a pas. */
    static Course published(Connection connection, String languageId, String level) throws SQLException {
        String levelId = level.toLowerCase(Locale.ROOT);
        try (var query = connection.prepareStatement("""
                select v.id, l.id as level_id, l.code, l.language_id from catalogue.track_versions v
                join catalogue.levels l on l.id = v.level_id
                where v.kind = 'course' and v.status = 'published' and (l.id = ? or lower(l.code) = ?)
                  and (?::text is null or l.language_id = ?)
                order by v.published_at desc nulls last limit 1
                """)) {
            query.setString(1, levelId);
            query.setString(2, levelId);
            query.setString(3, languageId);
            query.setString(4, languageId);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) return null;
                return new Course(rows.getObject("id", UUID.class), rows.getString("level_id"), rows.getString("code"),
                        rows.getString("language_id"));
            }
        }
    }

    /** Cours publiés de la langue (ou de toutes), dans l'ordre des niveaux. */
    static List<Course> publishedCourses(Connection connection, String languageId) throws SQLException {
        List<Course> courses = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select distinct on (l.id) v.id, l.id as level_id, l.code, l.language_id, l.position
                from catalogue.track_versions v join catalogue.levels l on l.id = v.level_id
                where v.kind = 'course' and v.status = 'published' and (?::text is null or l.language_id = ?)
                order by l.id, v.published_at desc nulls last
                """)) {
            query.setString(1, languageId);
            query.setString(2, languageId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    courses.add(new Course(rows.getObject("id", UUID.class), rows.getString("level_id"), rows.getString("code"),
                            rows.getString("language_id")));
                }
            }
        }
        courses.sort(java.util.Comparator.comparingInt((Course course) -> Cefr.rank(course.levelCode()))
                .thenComparing(Course::levelCode));
        return courses;
    }

    /** Cours d'une version publiée ou retirée ; null pour un brouillon, une banque ou une version inconnue. */
    static Course course(Connection connection, UUID versionId) throws SQLException {
        try (var query = connection.prepareStatement("""
                select l.id as level_id, l.code, l.language_id from catalogue.track_versions v
                join catalogue.levels l on l.id = v.level_id
                where v.id = ? and v.kind = 'course' and v.status in ('published', 'retired')
                """)) {
            query.setObject(1, versionId);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) return null;
                return new Course(versionId, rows.getString("level_id"), rows.getString("code"), rows.getString("language_id"));
            }
        }
    }

    /** Réservoir d'un cours, reconstruit s'il manque ou si son format est plus ancien. */
    static Pool read(Connection connection, ObjectMapper json, Course course) throws SQLException, JsonProcessingException {
        try (var query = connection.prepareStatement(
                "select builder, pool::text as pool from catalogue.game_pools where version_id = ?")) {
            query.setObject(1, course.versionId());
            try (var rows = query.executeQuery()) {
                if (rows.next() && rows.getInt("builder") >= GamePoolBuilder.FORMAT) {
                    return json.readValue(rows.getString("pool"), Pool.class);
                }
            }
        }
        Pool pool = build(connection, json, course);
        save(connection, json, course, pool);
        return pool;
    }

    /** Résumés des réservoirs des cours publiés (reconstruits au besoin). */
    static List<Summary> summaries(Connection connection, ObjectMapper json, String languageId)
            throws SQLException, JsonProcessingException {
        List<Summary> summaries = new ArrayList<>();
        for (Course course : publishedCourses(connection, languageId)) {
            Summary summary = storedSummary(connection, json, course);
            if (summary == null) {
                Pool pool = read(connection, json, course);
                summary = new Summary(course.levelCode(), course.versionId(), pool.builtAt(), pool.counts());
            }
            summaries.add(summary);
        }
        return List.copyOf(summaries);
    }

    private static Summary storedSummary(Connection connection, ObjectMapper json, Course course)
            throws SQLException, JsonProcessingException {
        try (var query = connection.prepareStatement(
                "select builder, built_at, counts::text as counts from catalogue.game_pools where version_id = ?")) {
            query.setObject(1, course.versionId());
            try (var rows = query.executeQuery()) {
                if (!rows.next() || rows.getInt("builder") < GamePoolBuilder.FORMAT) return null;
                return new Summary(course.levelCode(), course.versionId(),
                        rows.getObject("built_at", OffsetDateTime.class).toInstant().truncatedTo(ChronoUnit.SECONDS).toString(),
                        json.readValue(rows.getString("counts"), Counts.class));
            }
        }
    }

    /** Construit le réservoir d'un cours depuis ses modules et ses exercices. */
    static Pool build(Connection connection, ObjectMapper json, Course course) throws SQLException, JsonProcessingException {
        List<SourceModule> modules = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select id, title, position, vocabulary::text as vocabulary from catalogue.modules
                where version_id = ? order by position, id
                """)) {
            query.setObject(1, course.versionId());
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    String stored = rows.getString("vocabulary");
                    List<VocabularyEntry> entries = stored == null ? List.of()
                            : json.readValue(stored, new TypeReference<List<VocabularyEntry>>() {});
                    modules.add(new SourceModule(rows.getString("id"), rows.getString("title"), rows.getInt("position"), entries));
                }
            }
        }
        List<SourceOrder> orders = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select a.module_id, q.lesson_id, q.id as question_id, q.prompt, q.spec::text as spec
                from catalogue.activities a
                join catalogue.questions q on q.lesson_id = a.lesson_id
                where a.version_id = ? and a.kind in ('exercise', 'review') and q.type = 'order' and q.spec is not null
                  and not exists (select 1 from catalogue.media_placements p
                                  where p.version_id = a.version_id and p.activity_id = a.id
                                    and (p.usage = 'audio' or p.question_id = q.id))
                order by a.position, q.position
                """)) {
            query.setObject(1, course.versionId());
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    Spec spec = json.readValue(rows.getString("spec"), Spec.class);
                    orders.add(new SourceOrder(rows.getString("module_id"), rows.getString("lesson_id"),
                            rows.getString("question_id"), rows.getString("prompt"), spec.answers()));
                }
            }
        }
        return GamePoolBuilder.build(course.versionId(), course.languageId(), course.levelCode(),
                Instant.now().truncatedTo(ChronoUnit.SECONDS).toString(), modules, orders);
    }

    /** Enregistre un réservoir (le plus récent format gagne). */
    static void save(Connection connection, ObjectMapper json, Course course, Pool pool)
            throws SQLException, JsonProcessingException {
        try (var upsert = connection.prepareStatement("""
                insert into catalogue.game_pools (version_id, level_id, builder, built_at, counts, pool)
                values (?, ?, ?, ?, ?::jsonb, ?::jsonb)
                on conflict (version_id) do update set level_id = excluded.level_id, builder = excluded.builder,
                    built_at = excluded.built_at, counts = excluded.counts, pool = excluded.pool
                where catalogue.game_pools.builder <= excluded.builder
                """)) {
            upsert.setObject(1, course.versionId());
            upsert.setString(2, course.levelId());
            upsert.setInt(3, pool.format());
            upsert.setObject(4, OffsetDateTime.ofInstant(Instant.parse(pool.builtAt()), ZoneOffset.UTC));
            upsert.setString(5, json.writeValueAsString(pool.counts()));
            upsert.setString(6, json.writeValueAsString(pool));
            upsert.executeUpdate();
        }
    }
}

package org.linguacap.catalogue;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.agroal.api.AgroalDataSource;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.catalogue.QuizBankDocument.Changes;
import org.linguacap.catalogue.QuizBankDocument.Checks;
import org.linguacap.catalogue.QuizBankDocument.Content;
import org.linguacap.catalogue.QuizBankDocument.Counts;
import org.linguacap.catalogue.QuizBankDocument.Question;
import org.linguacap.catalogue.QuizBankDocument.Summary;
import org.linguacap.common.HttpError;

/**
 * Banques de quiz LinguaKlar en base (EVO-156) : un brouillon à la fois par niveau, une version publiée par niveau,
 * figée une fois publiée ; l'historique garde les versions retirées. Les créations, publications, retours à une version
 * et imports d'un même niveau passent l'un après l'autre (verrou de transaction du niveau).
 */
@ApplicationScoped
class QuizBankStore {
    private static final Logger LOG = Logger.getLogger(QuizBankStore.class);
    static final String NOT_FOUND = "Cette version de la banque de quiz est introuvable.";
    static final String FROZEN = "Cette version de la banque de quiz est publiée : créez un nouveau brouillon pour la modifier.";
    static final String STALE = "Ce brouillon a été modifié entre-temps (autre onglet ou import) : rechargez-le avant d’enregistrer.";
    static final String EDITOR_DRAFT = "Un brouillon modifié dans l’éditeur existe pour ce niveau : publiez-le ou abandonnez-le "
            + "d’abord, ou importez en remplaçant le brouillon (replaceDraft).";
    private static final String SUMMARY_COLUMNS = """
            b.id, b.level_id, l.code as level_code, b.number, b.status, b.title, b.course_share, b.note, b.question_count,
            b.stats::text as stats, b.source, b.saved_via, b.restored_from, b.revision, b.created_at, b.updated_at, b.published_at,
            b.retired_at
            """;
    private static final String DOCUMENT_COLUMNS = SUMMARY_COLUMNS + ", b.description, b.questions::text as questions, b.content_hash";
    private static final String FROM = " from catalogue.quiz_banks b join catalogue.levels l on l.id = b.level_id ";

    @Inject AgroalDataSource dataSource;
    @Inject ObjectMapper json;

    @FunctionalInterface
    interface Work<T> {
        T run(Connection connection) throws SQLException;
    }

    /** Niveau du catalogue et ses versions de banque, la plus récente d'abord. */
    public record LevelBanks(String levelId, String levelCode, String title, Summary published, Summary draft,
                             List<Summary> versions) {}

    /** Résultat d'un import : ce qui a été fait (ou serait fait à blanc), la version visée et les contrôles. */
    public record ImportResult(String levelId, String levelCode, boolean dryRun, String outcome, String message,
                               Summary bank, Integer publishedNumber, Checks checks, Changes changes) {}

    /** Options d'un import ; source : import (administrateur) ou content_key (clé de contenu). */
    record ImportOptions(boolean dryRun, boolean publish, boolean replaceDraft, String source, UUID by) {}

    // ——— Lecture ———

    List<LevelBanks> overview() {
        return read("list quiz banks", connection -> overview(connection));
    }

    List<LevelBanks> overview(Connection connection) throws SQLException {
        Map<String, LevelBanks> levels = new LinkedHashMap<>();
        try (var query = connection.prepareStatement("""
                select id, code, title from catalogue.levels
                where coalesce(language_id, 'de') = 'de' order by position nulls last, code
                """); var rows = query.executeQuery()) {
            while (rows.next()) {
                levels.put(rows.getString("id"), new LevelBanks(rows.getString("id"), rows.getString("code"),
                        rows.getString("title"), null, null, new ArrayList<>()));
            }
        }
        try (var query = connection.prepareStatement("select " + SUMMARY_COLUMNS + FROM + " order by b.level_id, b.number desc");
             var rows = query.executeQuery()) {
            while (rows.next()) {
                Summary summary = summary(rows);
                LevelBanks level = levels.get(summary.levelId());
                if (level == null) continue;
                level.versions().add(summary);
            }
        }
        List<LevelBanks> result = new ArrayList<>();
        for (LevelBanks level : levels.values()) {
            Summary published = level.versions().stream().filter(v -> "published".equals(v.status())).findFirst().orElse(null);
            Summary draft = level.versions().stream().filter(v -> "draft".equals(v.status())).findFirst().orElse(null);
            result.add(new LevelBanks(level.levelId(), level.levelCode(), level.title(), published, draft,
                    List.copyOf(level.versions())));
        }
        return result;
    }

    QuizBankDocument document(UUID bankId) {
        return read("read quiz bank", connection -> {
            QuizBankDocument document = byId(connection, bankId, false);
            if (document == null) throw HttpError.notFound(NOT_FOUND);
            return document;
        });
    }

    /** Version publiée d'un niveau (null sans version publiée). */
    QuizBankDocument published(String levelId) {
        return read("read published quiz bank", connection -> publishedOf(connection, levelId));
    }

    /** Identifiant du niveau pour un code (« A1 ») ou un identifiant (« a1 ») ; 404 inconnu. */
    String levelId(String level) {
        return read("read quiz bank level", connection -> levelOf(connection, level));
    }

    // ——— Brouillons ———

    /**
     * Nouveau brouillon du niveau : copie de la version demandée (du même niveau), sinon de la version publiée, sinon vide.
     * 409 si un brouillon existe déjà.
     */
    UUID create(String level, UUID fromBankId, UUID by) {
        return transaction("create quiz bank", connection -> create(connection, level, fromBankId, by));
    }

    UUID create(Connection connection, String level, UUID fromBankId, UUID by) throws SQLException {
        String levelId = levelOf(connection, level);
        lockLevel(connection, levelId);
        requireNoDraft(connection, levelId, "Un brouillon existe déjà pour ce niveau : reprenez-le.");
        QuizBankDocument source = fromBankId == null ? publishedOf(connection, levelId) : byId(connection, fromBankId, false);
        if (fromBankId != null && source == null) throw HttpError.notFound(NOT_FOUND);
        if (source != null && !source.levelId().equals(levelId)) {
            throw HttpError.badRequest("La version copiée appartient à un autre niveau.");
        }
        String code = levelCode(connection, levelId);
        Content content = source == null
                ? new Content(levelId, "Quiz LinguaKlar · " + code, "", QuizBankDocument.DEFAULT_COURSE_SHARE, "", List.of())
                : new Content(levelId, source.title(), source.description(), source.courseShare(), "", source.questions());
        return insert(connection, levelId, content, "editor", null, by);
    }

    /** Remplace le contenu d'un brouillon ; revision : celle que l'éditeur a lue (null : pas de contrôle). */
    QuizBankDocument save(UUID bankId, Content content, Integer revision, UUID by) {
        return transaction("save quiz bank", connection -> save(connection, bankId, content, revision, by));
    }

    QuizBankDocument save(Connection connection, UUID bankId, Content content, Integer revision, UUID by) throws SQLException {
        QuizBankDocument current = byId(connection, bankId, true);
        if (current == null) throw HttpError.notFound(NOT_FOUND);
        if (!"draft".equals(current.status())) throw HttpError.conflict(FROZEN);
        if (revision != null && revision != current.revision()) throw HttpError.conflict(STALE);
        update(connection, bankId, withLevel(content, current.levelId()), "editor", by);
        return byId(connection, bankId, false);
    }

    /** Abandonne un brouillon (une version publiée ou retirée reste dans l'historique). */
    void discard(UUID bankId) {
        transaction("discard quiz bank", connection -> discard(connection, bankId));
    }

    Void discard(Connection connection, UUID bankId) throws SQLException {
        QuizBankDocument current = byId(connection, bankId, true);
        if (current == null) throw HttpError.notFound(NOT_FOUND);
        if (!"draft".equals(current.status())) {
            throw HttpError.conflict("Une version publiée ou retirée reste dans l’historique : seul un brouillon s’abandonne.");
        }
        try (var delete = connection.prepareStatement("delete from catalogue.quiz_banks where id = ?")) {
            delete.setObject(1, bankId);
            delete.executeUpdate();
        }
        return null;
    }

    // ——— Publication et retour à une version ———

    /** Publie un brouillon complet ; la version publiée précédente du niveau est retirée. */
    QuizBankDocument publish(UUID bankId, UUID by) {
        return transaction("publish quiz bank", connection -> publish(connection, bankId, by));
    }

    QuizBankDocument publish(Connection connection, UUID bankId, UUID by) throws SQLException {
        QuizBankDocument current = byId(connection, bankId, false);
        if (current == null) throw HttpError.notFound(NOT_FOUND);
        lockLevel(connection, current.levelId());
        current = byId(connection, bankId, true);
        if (!"draft".equals(current.status())) throw HttpError.conflict("Seul un brouillon se publie.");
        requirePublishable(QuizBankDocument.check(current.content()));
        publishRow(connection, current.levelId(), bankId, by);
        return byId(connection, bankId, false);
    }

    /**
     * Retour à une version retirée : une nouvelle version, copie exacte de celle-ci, est publiée aussitôt (la version
     * publiée actuelle est retirée). Refusé si un brouillon attend (le publier ou l'abandonner d'abord).
     */
    QuizBankDocument restore(UUID bankId, UUID by) {
        return transaction("restore quiz bank", connection -> restore(connection, bankId, by));
    }

    QuizBankDocument restore(Connection connection, UUID bankId, UUID by) throws SQLException {
        QuizBankDocument source = byId(connection, bankId, false);
        if (source == null) throw HttpError.notFound(NOT_FOUND);
        lockLevel(connection, source.levelId());
        if ("published".equals(source.status())) throw HttpError.conflict("Cette version est déjà celle que jouent les quiz.");
        if ("draft".equals(source.status())) throw HttpError.conflict("Un brouillon se publie : il n’y a pas de retour à faire.");
        requireNoDraft(connection, source.levelId(),
                "Un brouillon attend pour ce niveau : publiez-le ou abandonnez-le avant de revenir à une version.");
        requirePublishable(QuizBankDocument.check(source.content()));
        Content content = new Content(source.levelId(), source.title(), source.description(), source.courseShare(),
                "Retour à la version " + source.number() + ".", source.questions());
        UUID id = insert(connection, source.levelId(), content, "restore", source.number(), by);
        publishRow(connection, source.levelId(), id, by);
        return byId(connection, id, false);
    }

    // ——— Import ———

    /**
     * Import d'un document (outil d'import, API, clé de contenu), idempotent par empreinte du contenu :
     * <ul>
     *   <li>identique à la version publiée : rien à faire (unchanged) ;</li>
     *   <li>identique au brouillon : le brouillon reste (draft_unchanged), ou il est publié si demandé (published) ;</li>
     *   <li>sinon le brouillon du niveau est créé ou remplacé (draft_saved), puis publié si demandé (published). Un
     *   brouillon modifié dans l'éditeur n'est remplacé qu'avec replaceDraft (409 sinon).</li>
     * </ul>
     * Publier exige une banque complète : sinon 409 et rien n'est écrit. À blanc (dryRun), rien n'est écrit et l'issue
     * annoncée est would_save ou would_publish.
     */
    ImportResult importBank(Content content, ImportOptions options) {
        return transaction("import quiz bank", connection -> importBank(connection, content, options));
    }

    ImportResult importBank(Connection connection, Content content, ImportOptions options) throws SQLException {
        String levelId = levelOf(connection, content.levelId());
        lockLevel(connection, levelId);
        String code = levelCode(connection, levelId);
        Content bank = withLevel(content, levelId);
        Checks checks = QuizBankDocument.check(bank);
        String hash = QuizBankDocument.hash(json, bank);
        QuizBankDocument published = publishedOf(connection, levelId);
        QuizBankDocument draft = draftOf(connection, levelId);
        Changes changes = QuizBankDocument.changes(bank.questions(), published);
        Integer publishedNumber = published == null ? null : published.number();
        if (published != null && hash.equals(published.contentHash())) {
            return new ImportResult(levelId, code, options.dryRun(), "unchanged",
                    "Banque " + code + " identique à la version publiée " + published.number() + " : rien à faire.",
                    published.summary(), publishedNumber, checks, changes);
        }
        if (options.publish()) requirePublishable(checks);
        if (draft != null && hash.equals(draft.contentHash())) {
            if (!options.publish()) {
                return new ImportResult(levelId, code, options.dryRun(), "draft_unchanged",
                        "Banque " + code + " identique au brouillon " + draft.number() + " : rien à enregistrer.",
                        draft.summary(), publishedNumber, checks, changes);
            }
            if (options.dryRun()) {
                return new ImportResult(levelId, code, true, "would_publish",
                        "Le brouillon " + draft.number() + " de la banque " + code + " serait publié.",
                        draft.summary(), publishedNumber, checks, changes);
            }
            publishRow(connection, levelId, draft.id(), options.by());
            return new ImportResult(levelId, code, false, "published",
                    "Banque " + code + " : version " + draft.number() + " publiée.",
                    byId(connection, draft.id(), false).summary(), draft.number(), checks, changes);
        }
        if (draft != null && "editor".equals(draft.savedVia()) && !options.replaceDraft()) {
            throw HttpError.conflict(EDITOR_DRAFT);
        }
        if (options.dryRun()) {
            return new ImportResult(levelId, code, true, options.publish() ? "would_publish" : "would_save",
                    options.publish()
                            ? "La banque " + code + " serait enregistrée et publiée (" + bank.questions().size() + " questions)."
                            : "La banque " + code + " serait enregistrée en brouillon (" + bank.questions().size() + " questions).",
                    draft == null ? null : draft.summary(), publishedNumber, checks, changes);
        }
        UUID id;
        if (draft == null) {
            id = insert(connection, levelId, bank, options.source(), null, options.by());
        } else {
            id = draft.id();
            update(connection, id, bank, options.source(), options.by());
        }
        if (!options.publish()) {
            QuizBankDocument saved = byId(connection, id, false);
            return new ImportResult(levelId, code, false, "draft_saved",
                    "Banque " + code + " enregistrée en brouillon (version " + saved.number() + ", "
                            + saved.questions().size() + " questions).",
                    saved.summary(), publishedNumber, checks, changes);
        }
        publishRow(connection, levelId, id, options.by());
        QuizBankDocument saved = byId(connection, id, false);
        return new ImportResult(levelId, code, false, "published",
                "Banque " + code + " : version " + saved.number() + " publiée (" + saved.questions().size() + " questions).",
                saved.summary(), saved.number(), checks, changes);
    }

    // ——— Écritures ———

    private UUID insert(Connection connection, String levelId, Content content, String source, Integer restoredFrom, UUID by)
            throws SQLException {
        try (var insert = connection.prepareStatement("""
                insert into catalogue.quiz_banks (level_id, number, title, description, course_share, note, questions, stats,
                                                  content_hash, source, saved_via, restored_from, created_by, updated_by)
                select ?, coalesce(max(number), 0) + 1, ?, ?, ?, ?, ?::jsonb, ?::jsonb, ?, ?, ?, ?, ?, ?
                from catalogue.quiz_banks where level_id = ?
                returning id
                """)) {
            insert.setString(1, levelId);
            insert.setString(2, content.title());
            insert.setString(3, content.description());
            insert.setInt(4, content.courseShare());
            insert.setString(5, content.note());
            insert.setString(6, write(content.questions()));
            insert.setString(7, write(QuizBankDocument.counts(content.questions())));
            insert.setString(8, QuizBankDocument.hash(json, content));
            insert.setString(9, source);
            insert.setString(10, source);
            insert.setObject(11, restoredFrom);
            insert.setObject(12, by);
            insert.setObject(13, by);
            insert.setString(14, levelId);
            try (var rows = insert.executeQuery()) {
                rows.next();
                return rows.getObject(1, UUID.class);
            }
        }
    }

    private void update(Connection connection, UUID bankId, Content content, String via, UUID by) throws SQLException {
        try (var update = connection.prepareStatement("""
                update catalogue.quiz_banks
                set title = ?, description = ?, course_share = ?, note = ?, questions = ?::jsonb, stats = ?::jsonb,
                    content_hash = ?, saved_via = ?, source = case when source = 'editor' and ? <> 'editor' then ? else source end,
                    revision = revision + 1, updated_by = ?, updated_at = now()
                where id = ? and status = 'draft'
                """)) {
            update.setString(1, content.title());
            update.setString(2, content.description());
            update.setInt(3, content.courseShare());
            update.setString(4, content.note());
            update.setString(5, write(content.questions()));
            update.setString(6, write(QuizBankDocument.counts(content.questions())));
            update.setString(7, QuizBankDocument.hash(json, content));
            update.setString(8, via);
            update.setString(9, via);
            update.setString(10, via);
            update.setObject(11, by);
            update.setObject(12, bankId);
            if (update.executeUpdate() == 0) throw HttpError.conflict(FROZEN);
        }
    }

    private static void publishRow(Connection connection, String levelId, UUID bankId, UUID by) throws SQLException {
        try (var retire = connection.prepareStatement("""
                update catalogue.quiz_banks set status = 'retired', retired_at = now()
                where level_id = ? and status = 'published'
                """)) {
            retire.setString(1, levelId);
            retire.executeUpdate();
        }
        try (var publish = connection.prepareStatement("""
                update catalogue.quiz_banks set status = 'published', published_at = now(), published_by = ?, updated_at = now()
                where id = ? and status = 'draft'
                """)) {
            publish.setObject(1, by);
            publish.setObject(2, bankId);
            if (publish.executeUpdate() == 0) throw HttpError.conflict("Seul un brouillon se publie.");
        }
    }

    private static void requirePublishable(Checks checks) {
        if (checks.publishable()) return;
        throw HttpError.conflict("La banque n’est pas prête : " + checks.issues().get(0).message()
                + (checks.issues().size() > 1 ? " (" + checks.issues().size() + " points à compléter)" : ""));
    }

    private static void requireNoDraft(Connection connection, String levelId, String message) throws SQLException {
        try (var query = connection.prepareStatement("select 1 from catalogue.quiz_banks where level_id = ? and status = 'draft'")) {
            query.setString(1, levelId);
            try (var rows = query.executeQuery()) {
                if (rows.next()) throw HttpError.conflict(message);
            }
        }
    }

    private static Content withLevel(Content content, String levelId) {
        return new Content(levelId, content.title(), content.description(), content.courseShare(), content.note(),
                content.questions());
    }

    // ——— Lectures internes ———

    QuizBankDocument byId(Connection connection, UUID bankId, boolean lock) throws SQLException {
        try (var query = connection.prepareStatement("select " + DOCUMENT_COLUMNS + FROM + " where b.id = ?"
                + (lock ? " for update of b" : ""))) {
            query.setObject(1, bankId);
            try (var rows = query.executeQuery()) {
                return rows.next() ? document(rows) : null;
            }
        }
    }

    QuizBankDocument publishedOf(Connection connection, String levelId) throws SQLException {
        return statusOf(connection, levelId, "published");
    }

    QuizBankDocument draftOf(Connection connection, String levelId) throws SQLException {
        return statusOf(connection, levelId, "draft");
    }

    private QuizBankDocument statusOf(Connection connection, String levelId, String status) throws SQLException {
        try (var query = connection.prepareStatement("select " + DOCUMENT_COLUMNS + FROM + " where b.level_id = ? and b.status = ?")) {
            query.setString(1, levelId);
            query.setString(2, status);
            try (var rows = query.executeQuery()) {
                return rows.next() ? document(rows) : null;
            }
        }
    }

    private static String levelOf(Connection connection, String level) throws SQLException {
        String value = level == null ? "" : level.strip();
        try (var query = connection.prepareStatement("select id from catalogue.levels where id = lower(?) or code = upper(?)")) {
            query.setString(1, value);
            query.setString(2, value);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) throw HttpError.notFound("Niveau inconnu du catalogue.");
                return rows.getString(1);
            }
        }
    }

    private static String levelCode(Connection connection, String levelId) throws SQLException {
        try (var query = connection.prepareStatement("select code from catalogue.levels where id = ?")) {
            query.setString(1, levelId);
            try (var rows = query.executeQuery()) {
                rows.next();
                return rows.getString(1);
            }
        }
    }

    /** Sérialise les écritures d'un même niveau (verrou de transaction, sans droit d'écriture sur levels). */
    private static void lockLevel(Connection connection, String levelId) throws SQLException {
        try (var lock = connection.prepareStatement("select pg_advisory_xact_lock(hashtext('catalogue.quiz_banks:' || ?))")) {
            lock.setString(1, levelId);
            lock.executeQuery().close();
        }
    }

    private Summary summary(ResultSet rows) throws SQLException {
        return new Summary(rows.getObject("id", UUID.class), rows.getString("level_id"), rows.getString("level_code"),
                rows.getInt("number"), rows.getString("status"), rows.getString("title"), rows.getInt("question_count"),
                counts(rows.getString("stats")), rows.getInt("course_share"), rows.getString("source"), rows.getString("saved_via"),
                rows.getString("note"),
                (Integer) rows.getObject("restored_from"), rows.getInt("revision"),
                text(rows.getObject("created_at", OffsetDateTime.class)), text(rows.getObject("updated_at", OffsetDateTime.class)),
                text(rows.getObject("published_at", OffsetDateTime.class)), text(rows.getObject("retired_at", OffsetDateTime.class)));
    }

    private QuizBankDocument document(ResultSet rows) throws SQLException {
        Summary summary = summary(rows);
        List<Question> questions = questions(rows.getString("questions"));
        return new QuizBankDocument(summary.id(), summary.levelId(), summary.levelCode(), summary.number(), summary.status(),
                summary.title(), rows.getString("description"), summary.courseShare(), summary.note(), questions,
                QuizBankDocument.counts(questions), summary.source(), summary.savedVia(), summary.restoredFrom(),
                summary.revision(), rows.getString("content_hash"), summary.createdAt(), summary.updatedAt(),
                summary.publishedAt(), summary.retiredAt());
    }

    private List<Question> questions(String value) throws SQLException {
        try {
            return json.readValue(value, new TypeReference<List<Question>>() {});
        } catch (JsonProcessingException error) {
            throw new SQLException("Questions de la banque illisibles", "XX000", error);
        }
    }

    private Counts counts(String value) throws SQLException {
        try {
            Counts counts = json.readValue(value, Counts.class);
            return counts.themes() == null ? QuizBankDocument.counts(List.of()) : counts;
        } catch (JsonProcessingException error) {
            throw new SQLException("Répartition de la banque illisible", "XX000", error);
        }
    }

    private String write(Object value) throws SQLException {
        try {
            return json.writeValueAsString(value);
        } catch (JsonProcessingException error) {
            throw new SQLException("Banque de quiz non sérialisable", "XX000", error);
        }
    }

    private static String text(OffsetDateTime value) {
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
        LOG.errorf("Catalogue database operation '%s' failed (SQLSTATE %s)", operation, error.getSQLState());
        if ("P0001".equals(error.getSQLState())) return HttpError.conflict(FROZEN);
        if ("23505".equals(error.getSQLState())) {
            return HttpError.conflict("La banque de quiz de ce niveau vient d’être modifiée par ailleurs : rechargez-la.");
        }
        return HttpError.unavailable("Le catalogue est temporairement indisponible.");
    }
}

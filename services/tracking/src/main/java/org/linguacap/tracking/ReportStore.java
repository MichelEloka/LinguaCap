package org.linguacap.tracking;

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
import org.linguacap.tracking.ReportRules.Viewer;

/**
 * Signalements (EVO-048) dans le schéma tracking : création (idempotence par clientId, débits sous un verrou
 * consultatif du signaleur), file et « Mes signalements », historique, prise en charge, réponse, note, résolution,
 * rejet, réouverture, masquage d'un message (administration) et avis au signaleur (catégorie « report »), écrits dans
 * la transaction de l'action. Les droits de lecture et de traitement sont décidés avant l'appel (ReportRules).
 *
 * <p>Retours des testeurs (EVO-058, cible {@code feature}) : débits propres (100 par jour, 3 ouverts par fonctionnalité,
 * hors des 10 signalements du jour), exclus de la file, de « Mes signalements » et de la cloche « Signalements » sans le
 * filtre {@code target=feature} ; avis au testeur vers l'espace « Tests » ; un retour « ne marche pas » clos comme
 * corrigé remet son verdict à « à retester ».
 */
@ApplicationScoped
class ReportStore {
    private static final Logger LOG = Logger.getLogger(ReportStore.class);
    private static final String REPORT_SELECT = """
            select r.id, r.number, r.reporter_id, r.reporter_role, r.category, r.target_kind, r.language_id, r.level_code,
                   r.track_version_id, r.activity_id, r.activity_title, r.anchor_kind, r.anchor_ref, r.anchor_index,
                   r.excerpt, r.context, r.session_id, r.message_id, r.question_message_id, r.screen,
                   r.technical::text as technical, r.text, r.status, r.resolution, r.duplicate_of, r.feature_id,
                   d.number as duplicate_number, r.assignee_id, r.created_at, r.updated_at, r.reporter_seen_at,
                   coalesce(e.hidden_at, qm.hidden_at, pm.hidden_at, wp.hidden_at, gm.hidden_at) as message_hidden_at,
                   (e.id is not null or qm.id is not null or pm.id is not null or wp.id is not null
                    or gm.id is not null and gm.deleted_at is null) as message_exists,
                   exists (select 1 from tracking.report_events v
                           where v.report_id = r.id and v.visible_to_reporter
                             and v.author_id is distinct from r.reporter_id
                             and v.created_at > coalesce(r.reporter_seen_at, '-infinity'::timestamptz)) as unseen,
                   r.peer_message_id, r.wall_post_id, coalesce(pm.text, wp.text, gm.text) as target_text,
                   r.group_message_id
            from tracking.reports r
            left join tracking.reports d on d.id = r.duplicate_of
            left join tracking.encouragements e on e.id = r.message_id
            left join tracking.course_question_messages qm on qm.id = r.question_message_id
            left join tracking.peer_messages pm on pm.id = r.peer_message_id
            left join tracking.wall_posts wp on wp.id = r.wall_post_id
            left join tracking.chat_group_messages gm on gm.id = r.group_message_id
            """;

    @Inject AgroalDataSource dataSource;

    @FunctionalInterface
    interface Work<T> {
        T run(Connection connection) throws SQLException;
    }

    /**
     * Signalement lu en base, avec l'état du message cité (masqué, encore présent), les réponses non vues et la
     * fonctionnalité d'un retour de testeur (null ailleurs) ; peerMessageId, wallPostId (EVO-100) : message entre élèves
     * ou publication du fil cités, targetText : leur texte entier (servi à l'administration seule).
     */
    record ReportRow(UUID id, long number, UUID reporterId, String reporterRole, String category, String targetKind,
                     String languageId, String levelCode, UUID trackVersionId, String activityId, String activityTitle,
                     ExchangeRules.Anchor anchor, String excerpt, String context, UUID sessionId, UUID messageId,
                     UUID questionMessageId, String screen, String technical, String text, String status,
                     String resolution, UUID duplicateOf, Long duplicateNumber, UUID assigneeId, OffsetDateTime createdAt,
                     OffsetDateTime updatedAt, OffsetDateTime messageHiddenAt, boolean messageExists, boolean unseen,
                     String featureId, UUID peerMessageId, UUID wallPostId, String targetText, UUID groupMessageId) {
        /** Signalement sans message de groupe (cibles antérieures à EVO-129). */
        ReportRow(UUID id, long number, UUID reporterId, String reporterRole, String category, String targetKind,
                  String languageId, String levelCode, UUID trackVersionId, String activityId, String activityTitle,
                  ExchangeRules.Anchor anchor, String excerpt, String context, UUID sessionId, UUID messageId,
                  UUID questionMessageId, String screen, String technical, String text, String status,
                  String resolution, UUID duplicateOf, Long duplicateNumber, UUID assigneeId, OffsetDateTime createdAt,
                  OffsetDateTime updatedAt, OffsetDateTime messageHiddenAt, boolean messageExists, boolean unseen,
                  String featureId, UUID peerMessageId, UUID wallPostId, String targetText) {
            this(id, number, reporterId, reporterRole, category, targetKind, languageId, levelCode, trackVersionId,
                    activityId, activityTitle, anchor, excerpt, context, sessionId, messageId, questionMessageId, screen,
                    technical, text, status, resolution, duplicateOf, duplicateNumber, assigneeId, createdAt, updatedAt,
                    messageHiddenAt, messageExists, unseen, featureId, peerMessageId, wallPostId, targetText, null);
        }

        /** Signalement sans message entre élèves ni publication du fil (cibles antérieures à EVO-100). */
        ReportRow(UUID id, long number, UUID reporterId, String reporterRole, String category, String targetKind,
                  String languageId, String levelCode, UUID trackVersionId, String activityId, String activityTitle,
                  ExchangeRules.Anchor anchor, String excerpt, String context, UUID sessionId, UUID messageId,
                  UUID questionMessageId, String screen, String technical, String text, String status,
                  String resolution, UUID duplicateOf, Long duplicateNumber, UUID assigneeId, OffsetDateTime createdAt,
                  OffsetDateTime updatedAt, OffsetDateTime messageHiddenAt, boolean messageExists, boolean unseen,
                  String featureId) {
            this(id, number, reporterId, reporterRole, category, targetKind, languageId, levelCode, trackVersionId,
                    activityId, activityTitle, anchor, excerpt, context, sessionId, messageId, questionMessageId, screen,
                    technical, text, status, resolution, duplicateOf, duplicateNumber, assigneeId, createdAt, updatedAt,
                    messageHiddenAt, messageExists, unseen, featureId, null, null, null, null);
        }
    }

    record EventRow(UUID id, UUID authorId, String authorRole, String kind, String status, String resolution, String text,
                    boolean visibleToReporter, OffsetDateTime createdAt) {}

    /**
     * Signalement à enregistrer : cible vérifiée, extrait figé, contexte technique contrôlé (JSON) ; featureId : retour
     * d'un testeur (cible feature, EVO-058), null ailleurs.
     */
    record NewReport(UUID reporterId, String reporterRole, String category, String targetKind, String languageId,
                     String levelCode, UUID trackVersionId, String activityId, String activityTitle,
                     ExchangeRules.Anchor anchor, String excerpt, String context, UUID sessionId, UUID messageId,
                     UUID questionMessageId, String screen, String technical, String text, UUID clientId,
                     String featureId, UUID peerMessageId, UUID wallPostId, UUID groupMessageId) {
        /** Signalement sans message de groupe (cibles antérieures à EVO-129). */
        NewReport(UUID reporterId, String reporterRole, String category, String targetKind, String languageId,
                  String levelCode, UUID trackVersionId, String activityId, String activityTitle,
                  ExchangeRules.Anchor anchor, String excerpt, String context, UUID sessionId, UUID messageId,
                  UUID questionMessageId, String screen, String technical, String text, UUID clientId,
                  String featureId, UUID peerMessageId, UUID wallPostId) {
            this(reporterId, reporterRole, category, targetKind, languageId, levelCode, trackVersionId, activityId,
                    activityTitle, anchor, excerpt, context, sessionId, messageId, questionMessageId, screen, technical, text,
                    clientId, featureId, peerMessageId, wallPostId, null);
        }

        /** Message d'un groupe de discussion (EVO-129) : extrait figé, texte entier lu par l'administration. */
        static NewReport groupMessage(UUID reporterId, String reporterRole, String category, UUID groupMessageId,
                                      String excerpt, String screen, String technical, String text, UUID clientId) {
            return new NewReport(reporterId, reporterRole, category, ReportRules.GROUP_MESSAGE, null, null, null, null, null,
                    null, excerpt, null, null, null, null, screen, technical, text, clientId, null, null, null, groupMessageId);
        }

        /** Signalement d'un élément de la plateforme (activité, message, réponse, écran) : sans fonctionnalité. */
        NewReport(UUID reporterId, String reporterRole, String category, String targetKind, String languageId,
                  String levelCode, UUID trackVersionId, String activityId, String activityTitle,
                  ExchangeRules.Anchor anchor, String excerpt, String context, UUID sessionId, UUID messageId,
                  UUID questionMessageId, String screen, String technical, String text, UUID clientId) {
            this(reporterId, reporterRole, category, targetKind, languageId, levelCode, trackVersionId, activityId,
                    activityTitle, anchor, excerpt, context, sessionId, messageId, questionMessageId, screen, technical, text,
                    clientId, null, null, null);
        }

        NewReport(UUID reporterId, String reporterRole, String category, String targetKind, String languageId,
                  String levelCode, UUID trackVersionId, String activityId, String activityTitle,
                  ExchangeRules.Anchor anchor, String excerpt, String context, UUID sessionId, UUID messageId,
                  UUID questionMessageId, String screen, String technical, String text, UUID clientId, String featureId) {
            this(reporterId, reporterRole, category, targetKind, languageId, levelCode, trackVersionId, activityId,
                    activityTitle, anchor, excerpt, context, sessionId, messageId, questionMessageId, screen, technical, text,
                    clientId, featureId, null, null);
        }

        /** Retour d'un testeur sur une fonctionnalité : bogue (« ne marche pas ») ou idée, sans autre cible. */
        static NewReport feature(UUID reporterId, String reporterRole, String category, String featureId, String screen,
                                 String technical, String text, UUID clientId) {
            return new NewReport(reporterId, reporterRole, category, ReportRules.FEATURE, null, null, null, null, null,
                    null, "", null, null, null, null, screen, technical, text, clientId, featureId);
        }

        /** Message entre élèves (EVO-100) : extrait figé (300 caractères), le texte entier reste lu par l'administration. */
        static NewReport peerMessage(UUID reporterId, String reporterRole, String category, UUID peerMessageId,
                                     String excerpt, String screen, String technical, String text, UUID clientId) {
            return new NewReport(reporterId, reporterRole, category, ReportRules.PEER_MESSAGE, null, null, null, null, null,
                    null, excerpt, null, null, null, null, screen, technical, text, clientId, null, peerMessageId, null);
        }

        /** Publication du fil d'une école (EVO-100). */
        static NewReport wallPost(UUID reporterId, String reporterRole, String category, UUID wallPostId, String excerpt,
                                  String screen, String technical, String text, UUID clientId) {
            return new NewReport(reporterId, reporterRole, category, ReportRules.WALL_POST, null, null, null, null, null,
                    null, excerpt, null, null, null, null, screen, technical, text, clientId, null, null, wallPostId);
        }

        boolean feature() {
            return ReportRules.FEATURE.equals(targetKind);
        }
    }

    record Created(ReportRow report, boolean replay) {}

    record Counts(int fresh, int inProgress) {}

    /** Message d'un fil cité : fil (élève, canal), auteur, texte et masquage. */
    /** Message d'un fil cité : élève, canal, suiveur du fil (canal follower, null ailleurs), auteur, texte et masquage. */
    record MessageTarget(UUID id, UUID learnerId, String channel, UUID authorId, String text, OffsetDateTime hiddenAt,
                         UUID followerId) {}

    /** Réponse à une question citée : question (élève, activité), auteur, texte et masquage. */
    record QuestionMessageTarget(UUID id, UUID questionId, UUID learnerId, String languageId, String levelCode,
                                 UUID trackVersionId, String activityId, String activityTitle, UUID authorId, String text,
                                 OffsetDateTime hiddenAt) {}

    // --- Création -------------------------------------------------------------------------------------------------

    Created create(NewReport report, OffsetDateTime now) {
        return transaction("create report", connection -> create(connection, report, now));
    }

    /**
     * Enregistre un signalement. Sous le verrou du signaleur : un clientId déjà vu renvoie le signalement enregistré
     * (replay, hors débit) ; 10 signalements par jour du pilote (le 11e : 409) et 3 ouverts au plus sur un même élément.
     * Retours des testeurs (cible feature) : hors de ce débit, 100 par jour et 3 ouverts par fonctionnalité (409).
     */
    static Created create(Connection connection, NewReport report, OffsetDateTime now) throws SQLException {
        ExchangeStore.lock(connection, "tracking.reports:" + report.reporterId());
        try (var query = connection.prepareStatement(
                "select id from tracking.reports where reporter_id = ? and client_id = ?")) {
            query.setObject(1, report.reporterId());
            query.setObject(2, report.clientId());
            try (var rows = query.executeQuery()) {
                if (rows.next()) return new Created(report(connection, rows.getObject(1, UUID.class)), true);
            }
        }
        if (report.feature()) {
            checkFeatureRates(connection, report, now);
            return new Created(report(connection, insert(connection, report)), false);
        }
        try (var query = connection.prepareStatement("""
                select count(*) from tracking.reports where reporter_id = ? and created_at >= ? and target_kind <> 'feature'
                """)) {
            query.setObject(1, report.reporterId());
            query.setObject(2, ExchangeRules.dayStart(now));
            ExchangeRules.checkRate(count(query), ReportRules.PER_DAY,
                    "Vous avez déjà envoyé 10 signalements aujourd’hui : vous pourrez en envoyer d’autres demain.");
        }
        ExchangeRules.Anchor anchor = report.anchor();
        try (var query = connection.prepareStatement("""
                select count(*) from tracking.reports
                where reporter_id = ? and status in ('new', 'in_progress') and target_kind = ?
                  and level_code is not distinct from ? and activity_id is not distinct from ?
                  and anchor_kind is not distinct from ? and anchor_ref is not distinct from ?
                  and message_id is not distinct from ? and question_message_id is not distinct from ?
                  and (target_kind <> 'screen' or screen is not distinct from ?)
                  and peer_message_id is not distinct from ? and wall_post_id is not distinct from ?
                  and group_message_id is not distinct from ?
                """)) {
            query.setObject(1, report.reporterId());
            query.setString(2, report.targetKind());
            query.setString(3, report.levelCode());
            query.setString(4, report.activityId());
            query.setString(5, anchor == null ? null : anchor.kind());
            query.setString(6, anchor == null ? null : anchor.ref());
            query.setObject(7, report.messageId());
            query.setObject(8, report.questionMessageId());
            query.setString(9, report.screen());
            query.setObject(10, report.peerMessageId());
            query.setObject(11, report.wallPostId());
            query.setObject(12, report.groupMessageId());
            ExchangeRules.checkRate(count(query), ReportRules.OPEN_PER_ELEMENT,
                    "Vous avez déjà 3 signalements en cours sur cet élément : l’équipe les examine.");
        }
        return new Created(report(connection, insert(connection, report)), false);
    }

    /** Débits d'un retour de testeur : 100 par jour du pilote, 3 ouverts au plus sur une même fonctionnalité (409). */
    private static void checkFeatureRates(Connection connection, NewReport report, OffsetDateTime now) throws SQLException {
        try (var query = connection.prepareStatement("""
                select count(*) from tracking.reports where reporter_id = ? and created_at >= ? and target_kind = 'feature'
                """)) {
            query.setObject(1, report.reporterId());
            query.setObject(2, ExchangeRules.dayStart(now));
            ExchangeRules.checkRate(count(query), ReportRules.FEATURE_PER_DAY,
                    "Vous avez déjà envoyé 100 retours de test aujourd’hui : vous pourrez en envoyer d’autres demain.");
        }
        try (var query = connection.prepareStatement("""
                select count(*) from tracking.reports
                where reporter_id = ? and target_kind = 'feature' and feature_id = ? and status in ('new', 'in_progress')
                """)) {
            query.setObject(1, report.reporterId());
            query.setString(2, report.featureId());
            ExchangeRules.checkRate(count(query), ReportRules.OPEN_PER_FEATURE,
                    "Vous avez déjà 3 retours en cours sur cette fonctionnalité : l’équipe les examine.");
        }
    }

    private static UUID insert(Connection connection, NewReport report) throws SQLException {
        ExchangeRules.Anchor anchor = report.anchor();
        try (var insert = connection.prepareStatement("""
                insert into tracking.reports (reporter_id, reporter_role, category, target_kind, language_id, level_code,
                    track_version_id, activity_id, activity_title, anchor_kind, anchor_ref, anchor_index, excerpt, context,
                    session_id, message_id, question_message_id, screen, technical, text, client_id, feature_id, created_at,
                    updated_at, reporter_seen_at, peer_message_id, wall_post_id, group_message_id)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?, ?, clock_timestamp(),
                    clock_timestamp(), clock_timestamp(), ?, ?, ?)
                returning id
                """)) {
            int index = 1;
            insert.setObject(index++, report.reporterId());
            insert.setString(index++, report.reporterRole());
            insert.setString(index++, report.category());
            insert.setString(index++, report.targetKind());
            insert.setString(index++, report.languageId());
            insert.setString(index++, report.levelCode());
            insert.setObject(index++, report.trackVersionId());
            insert.setString(index++, report.activityId());
            insert.setString(index++, report.activityTitle() == null ? null
                    : ExchangeRules.clip(report.activityTitle(), ExchangeRules.TITLE_MAX));
            insert.setString(index++, anchor == null ? null : anchor.kind());
            insert.setString(index++, anchor == null ? null : anchor.ref());
            insert.setObject(index++, anchor == null ? null : anchor.index());
            insert.setString(index++, ExchangeRules.clip(report.excerpt() == null ? "" : report.excerpt(),
                    ReportRules.EXCERPT_MAX));
            insert.setString(index++, report.context());
            insert.setObject(index++, report.sessionId());
            insert.setObject(index++, report.messageId());
            insert.setObject(index++, report.questionMessageId());
            insert.setString(index++, report.screen());
            insert.setString(index++, report.technical() == null ? "{}" : report.technical());
            insert.setString(index++, report.text());
            insert.setObject(index++, report.clientId());
            insert.setString(index++, report.featureId());
            insert.setObject(index++, report.peerMessageId());
            insert.setObject(index++, report.wallPostId());
            insert.setObject(index, report.groupMessageId());
            try (var rows = insert.executeQuery()) {
                rows.next();
                return rows.getObject(1, UUID.class);
            }
        }
    }

    // --- Lecture --------------------------------------------------------------------------------------------------

    ReportRow report(UUID id) {
        return read("read report", connection -> report(connection, id));
    }

    static ReportRow report(Connection connection, UUID id) throws SQLException {
        try (var query = connection.prepareStatement(REPORT_SELECT + " where r.id = ?")) {
            query.setObject(1, id);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) throw HttpError.notFound("Signalement introuvable.");
                return row(rows);
            }
        }
    }

    List<ReportRow> list(Viewer viewer, String scope, boolean feature, String status, String category, int limit) {
        return read("list reports", connection -> list(connection, viewer, scope, feature, status, category, limit));
    }

    static List<ReportRow> list(Connection connection, Viewer viewer, String scope, String status, String category,
                                int limit) throws SQLException {
        return list(connection, viewer, scope, false, status, category, limit);
    }

    /**
     * « Mes signalements » (les plus récemment actifs d'abord) ou file de l'équipe dans la portée de l'appelant
     * (nouveaux, puis en cours, puis traités ; les plus récents d'abord) ; {@code feature} : retours des testeurs
     * seulement, sinon ils sont exclus.
     */
    static List<ReportRow> list(Connection connection, Viewer viewer, String scope, boolean feature, String status,
                                String category, int limit) throws SQLException {
        boolean mine = "mine".equals(scope);
        StringBuilder sql = new StringBuilder(REPORT_SELECT).append(" where ").append(scopeSql(viewer, mine, feature));
        if (status != null) sql.append(" and r.status = ?");
        if (category != null) sql.append(" and r.category = ?");
        sql.append(mine ? " order by r.updated_at desc, r.id desc"
                : " order by case r.status when 'new' then 0 when 'in_progress' then 1 else 2 end, r.created_at desc, r.id desc");
        sql.append(" limit ?");
        List<ReportRow> reports = new ArrayList<>();
        try (var query = connection.prepareStatement(sql.toString())) {
            int index = 1;
            if (mine) query.setObject(index++, viewer.id());
            if (status != null) query.setString(index++, status);
            if (category != null) query.setString(index++, category);
            query.setInt(index, limit);
            try (var rows = query.executeQuery()) {
                while (rows.next()) reports.add(row(rows));
            }
        }
        return reports;
    }

    Counts counts(Viewer viewer, String scope, boolean feature) {
        return read("count reports", connection -> counts(connection, viewer, scope, feature));
    }

    static Counts counts(Connection connection, Viewer viewer, String scope) throws SQLException {
        return counts(connection, viewer, scope, false);
    }

    static Counts counts(Connection connection, Viewer viewer, String scope, boolean feature) throws SQLException {
        boolean mine = "mine".equals(scope);
        try (var query = connection.prepareStatement("""
                select count(*) filter (where r.status = 'new'), count(*) filter (where r.status = 'in_progress')
                from tracking.reports r where""" + " " + scopeSql(viewer, mine, feature))) {
            if (mine) query.setObject(1, viewer.id());
            try (var rows = query.executeQuery()) {
                rows.next();
                return new Counts(rows.getInt(1), rows.getInt(2));
            }
        }
    }

    /**
     * « À traiter » de la cloche (genre reports) : signalements nouveaux dans la portée de l'appelant et ceux qu'il a
     * pris en charge (administration : tous ; permission Catalogue : contenus et supports d'activité hors examen). Les
     * retours des testeurs n'y sont pas : ils ont leur propre élément (tests).
     */
    int todo(Viewer viewer) {
        if (!viewer.handler()) return 0;
        return read("count reports to handle", connection -> todo(connection, viewer));
    }

    static int todo(Connection connection, Viewer viewer) throws SQLException {
        if (!viewer.handler()) return 0;
        try (var query = connection.prepareStatement("select count(*) from tracking.reports r where "
                + scopeSql(viewer, false, false)
                + " and (r.status = 'new' or r.status = 'in_progress' and r.assignee_id = ?)")) {
            query.setObject(1, viewer.id());
            return count(query);
        }
    }

    /**
     * Portée : les signalements de l'appelant (un paramètre), ou la file (administration : tout ; permission Catalogue :
     * contenus et supports d'activité, jamais un retour de testeur) ; retours des testeurs seulement ({@code feature}),
     * sinon exclus.
     */
    private static String scopeSql(Viewer viewer, boolean mine, boolean feature) {
        String target = feature ? "r.target_kind = 'feature'" : "r.target_kind <> 'feature'";
        if (mine) return "r.reporter_id = ? and " + target;
        if (viewer.admin()) return target;
        return viewer.handler() && !feature ? ReportRules.CATALOGUE_SCOPE_SQL : "false";
    }

    List<EventRow> events(UUID reportId) {
        return read("read report events", connection -> events(connection, reportId));
    }

    static List<EventRow> events(Connection connection, UUID reportId) throws SQLException {
        List<EventRow> events = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select id, author_id, author_role, kind, status, resolution, text, visible_to_reporter, created_at
                from tracking.report_events where report_id = ? order by created_at, id
                """)) {
            query.setObject(1, reportId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    events.add(new EventRow(rows.getObject("id", UUID.class), rows.getObject("author_id", UUID.class),
                            rows.getString("author_role"), rows.getString("kind"), rows.getString("status"),
                            rows.getString("resolution"), rows.getString("text"), rows.getBoolean("visible_to_reporter"),
                            rows.getObject("created_at", OffsetDateTime.class)));
                }
            }
        }
        return events;
    }

    MessageTarget messageTarget(UUID messageId) {
        return read("read reported message", connection -> {
            try (var query = connection.prepareStatement("""
                    select id, learner_id, channel, author_id, text, hidden_at, follower_id
                    from tracking.encouragements where id = ?
                    """)) {
                query.setObject(1, messageId);
                try (var rows = query.executeQuery()) {
                    if (!rows.next()) return null;
                    return new MessageTarget(rows.getObject("id", UUID.class), rows.getObject("learner_id", UUID.class),
                            rows.getString("channel"), rows.getObject("author_id", UUID.class), rows.getString("text"),
                            rows.getObject("hidden_at", OffsetDateTime.class), rows.getObject("follower_id", UUID.class));
                }
            }
        });
    }

    QuestionMessageTarget questionMessageTarget(UUID messageId) {
        return read("read reported answer", connection -> {
            try (var query = connection.prepareStatement("""
                    select m.id, m.question_id, q.learner_id, q.language_id, q.level_code, q.track_version_id,
                           q.activity_id, q.activity_title, m.author_id, m.text, m.hidden_at
                    from tracking.course_question_messages m join tracking.course_questions q on q.id = m.question_id
                    where m.id = ?
                    """)) {
                query.setObject(1, messageId);
                try (var rows = query.executeQuery()) {
                    if (!rows.next()) return null;
                    return new QuestionMessageTarget(rows.getObject("id", UUID.class),
                            rows.getObject("question_id", UUID.class), rows.getObject("learner_id", UUID.class),
                            rows.getString("language_id"), rows.getString("level_code"),
                            rows.getObject("track_version_id", UUID.class), rows.getString("activity_id"),
                            rows.getString("activity_title"), rows.getObject("author_id", UUID.class),
                            rows.getString("text"), rows.getObject("hidden_at", OffsetDateTime.class));
                }
            }
        });
    }

    // --- Traitement -----------------------------------------------------------------------------------------------

    /** Prise en charge (nouveau ou en cours, 409 si clos) : l'appelant devient responsable ; sans effet s'il l'est déjà. */
    ReportRow take(UUID id, Viewer actor) {
        return transaction("take report", connection -> take(connection, id, actor));
    }

    static ReportRow take(Connection connection, UUID id, Viewer actor) throws SQLException {
        ReportRow report = locked(connection, id);
        ReportRules.requireOpen(report.status());
        if (ReportRules.IN_PROGRESS.equals(report.status()) && actor.id().equals(report.assigneeId())) return report;
        update(connection, id, ReportRules.IN_PROGRESS, null, null, actor.id());
        if (ReportRules.NEW.equals(report.status())) {
            event(connection, id, actor, "status", ReportRules.IN_PROGRESS, null, null, true, null);
        }
        return report(connection, id);
    }

    /** Réponse 201 ou rejouée (même clientId : rien de plus) ; un signalement nouveau passe « en cours ». */
    record Replied(ReportRow report, boolean replay) {}

    Replied reply(UUID id, Viewer actor, String text, UUID clientId) {
        return transaction("reply to report", connection -> reply(connection, id, actor, text, clientId));
    }

    /**
     * Réponse de l'équipe, visible du signaleur (signée « L'équipe LinguaKlar ») ; avis report_answered au signaleur,
     * jamais à l'auteur de la réponse.
     */
    static Replied reply(Connection connection, UUID id, Viewer actor, String text, UUID clientId) throws SQLException {
        ReportRow report = locked(connection, id);
        try (var query = connection.prepareStatement(
                "select 1 from tracking.report_events where report_id = ? and client_id = ?")) {
            query.setObject(1, id);
            query.setObject(2, clientId);
            try (var rows = query.executeQuery()) {
                if (rows.next()) return new Replied(report, true);
            }
        }
        UUID eventId = event(connection, id, actor, "reply", null, null, text, true, clientId);
        if (ReportRules.NEW.equals(report.status())) {
            update(connection, id, ReportRules.IN_PROGRESS, null, null, actor.id());
        } else {
            touch(connection, id);
        }
        avis(connection, report, eventId, actor.id(), "report_answered",
                ReportRules.answeredTitle(report.number(), report.targetKind()), ExchangeRules.preview(text));
        SchoolStore.own(connection, actor.id(), JournalRules.REPORT_ANSWERED, null, null, null, false);
        return new Replied(report(connection, id), false);
    }

    /** Note interne : jamais visible du signaleur, aucun avis. */
    ReportRow note(UUID id, Viewer actor, String text) {
        return transaction("note report", connection -> note(connection, id, actor, text));
    }

    static ReportRow note(Connection connection, UUID id, Viewer actor, String text) throws SQLException {
        locked(connection, id);
        event(connection, id, actor, "note", null, null, text, false, null);
        touch(connection, id);
        return report(connection, id);
    }

    ReportRow resolve(UUID id, Viewer actor, String resolution, String text, UUID duplicateOf) {
        return transaction("resolve report", connection -> resolve(connection, id, actor, resolution, text, duplicateOf));
    }

    /** Résolution (ouvert seulement, 409 sinon) ; doublon d'un signalement existant (400 sinon) ; avis report_resolved. */
    static ReportRow resolve(Connection connection, UUID id, Viewer actor, String resolution, String text, UUID duplicateOf)
            throws SQLException {
        ReportRow report = locked(connection, id);
        ReportRules.requireOpen(report.status());
        ReportRules.checkDuplicate(resolution, duplicateOf, id);
        Long duplicateNumber = null;
        if (duplicateOf != null) {
            try (var query = connection.prepareStatement("select number from tracking.reports where id = ?")) {
                query.setObject(1, duplicateOf);
                try (var rows = query.executeQuery()) {
                    if (!rows.next()) throw HttpError.badRequest("Le signalement d’origine est introuvable.");
                    duplicateNumber = rows.getLong(1);
                }
            }
        }
        close(connection, report, actor, ReportRules.RESOLVED, resolution, duplicateOf, duplicateNumber, text);
        SchoolStore.own(connection, actor.id(), JournalRules.REPORT_RESOLVED, null, null, null, false);
        return report(connection, id);
    }

    ReportRow reject(UUID id, Viewer actor, String text) {
        return transaction("reject report", connection -> reject(connection, id, actor, text));
    }

    /** Rejet (ouvert seulement) : clos sans suite, avis report_resolved au signaleur. */
    static ReportRow reject(Connection connection, UUID id, Viewer actor, String text) throws SQLException {
        ReportRow report = locked(connection, id);
        ReportRules.requireOpen(report.status());
        close(connection, report, actor, ReportRules.REJECTED, null, null, null, text);
        SchoolStore.own(connection, actor.id(), JournalRules.REPORT_REJECTED, null, null, null, false);
        return report(connection, id);
    }

    ReportRow reopen(UUID id, Viewer actor) {
        return transaction("reopen report", connection -> reopen(connection, id, actor));
    }

    /** Réouverture d'un signalement clos (409 s'il est ouvert) : « en cours », pris en charge par l'appelant. */
    static ReportRow reopen(Connection connection, UUID id, Viewer actor) throws SQLException {
        ReportRow report = locked(connection, id);
        ReportRules.requireClosed(report.status());
        update(connection, id, ReportRules.IN_PROGRESS, null, null, actor.id());
        event(connection, id, actor, "status", ReportRules.IN_PROGRESS, null, null, true, null);
        return report(connection, id);
    }

    ReportRow hideMessage(UUID id, Viewer actor) {
        return transaction("hide reported message", connection -> hideMessage(connection, id, actor));
    }

    /**
     * Modération (administration seule, vérifiée avant) : le message cité est masqué ; chaque signalement encore ouvert
     * sur ce message est résolu « masqué par la modération », avec un avis à son auteur. Rejouable sans effet.
     */
    static ReportRow hideMessage(Connection connection, UUID id, Viewer actor) throws SQLException {
        ReportRow report = locked(connection, id);
        // Cible masquable : message d'un fil, réponse à une question, message entre élèves, publication du fil (EVO-100).
        UUID target;
        String table;
        String column;
        switch (report.targetKind()) {
            case ReportRules.MESSAGE -> {
                target = report.messageId();
                table = "tracking.encouragements";
                column = "message_id";
            }
            case ReportRules.PEER_MESSAGE -> {
                target = report.peerMessageId();
                table = "tracking.peer_messages";
                column = "peer_message_id";
            }
            case ReportRules.WALL_POST -> {
                target = report.wallPostId();
                table = "tracking.wall_posts";
                column = "wall_post_id";
            }
            case ReportRules.GROUP_MESSAGE -> {
                target = report.groupMessageId();
                table = "tracking.chat_group_messages";
                column = "group_message_id";
            }
            default -> {
                target = report.questionMessageId();
                table = "tracking.course_question_messages";
                column = "question_message_id";
            }
        }
        try (var exists = connection.prepareStatement("select 1 from " + table + " where id = ? for update")) {
            exists.setObject(1, target);
            try (var rows = exists.executeQuery()) {
                if (!rows.next()) throw HttpError.notFound("Ce message n’existe plus.");
            }
        }
        try (var hide = connection.prepareStatement("update " + table
                + " set hidden_at = clock_timestamp(), hidden_by = ? where id = ? and hidden_at is null")) {
            hide.setObject(1, actor.id());
            hide.setObject(2, target);
            if (hide.executeUpdate() > 0) {
                SchoolStore.own(connection, actor.id(), JournalRules.MESSAGE_HIDDEN, null, null, null, false);
                // EVO-145 : son auteur l'apprend (avis, vignette, appareil), sans le texte du message.
                MessageNotices.hidden(connection, report.targetKind(), target, actor.id());
            }
        }
        List<UUID> open = new ArrayList<>();
        try (var query = connection.prepareStatement("select id from tracking.reports where "
                + column + " = ? and status in ('new', 'in_progress')"
                + " order by created_at, id for update")) {
            query.setObject(1, target);
            try (var rows = query.executeQuery()) {
                while (rows.next()) open.add(rows.getObject(1, UUID.class));
            }
        }
        for (UUID reportId : open) {
            close(connection, report(connection, reportId), actor, ReportRules.RESOLVED, ReportRules.MODERATED, null, null,
                    ReportRules.MODERATED_TEXT);
        }
        return report(connection, id);
    }

    /** Signalement vu par son auteur (réponses et changements d'état lus). */
    ReportRow markSeen(UUID id, UUID reporterId) {
        return transaction("mark report seen", connection -> markSeen(connection, id, reporterId));
    }

    static ReportRow markSeen(Connection connection, UUID id, UUID reporterId) throws SQLException {
        try (var update = connection.prepareStatement(
                "update tracking.reports set reporter_seen_at = clock_timestamp() where id = ? and reporter_id = ?")) {
            update.setObject(1, id);
            update.setObject(2, reporterId);
            if (update.executeUpdate() == 0) throw HttpError.notFound("Signalement introuvable.");
        }
        return report(connection, id);
    }

    // --- Aides ----------------------------------------------------------------------------------------------------

    /**
     * Clôture : état, résolution, événement visible du signaleur, avis report_resolved ; un retour « ne marche pas »
     * corrigé remet le verdict du testeur à « à retester » (s'il existe encore).
     */
    private static void close(Connection connection, ReportRow report, Viewer actor, String status, String resolution,
                              UUID duplicateOf, Long duplicateNumber, String text) throws SQLException {
        UUID assignee = report.assigneeId() == null ? actor.id() : report.assigneeId();
        update(connection, report.id(), status, resolution, duplicateOf, assignee);
        UUID eventId = event(connection, report.id(), actor, "status", status, resolution, text, true, null);
        boolean rejected = ReportRules.REJECTED.equals(status);
        avis(connection, report, eventId, actor.id(), "report_resolved",
                ReportRules.closedTitle(report.number(), rejected, report.targetKind(), resolution),
                ReportRules.closedBody(resolution, duplicateNumber, ReportRules.MODERATED.equals(resolution) ? null : text,
                        report.targetKind()));
        if (ReportRules.retest(report.targetKind(), report.category(), status, resolution) && report.reporterId() != null) {
            TestStore.retest(connection, report.reporterId(), report.featureId(), actor.id());
        }
    }

    private static ReportRow locked(Connection connection, UUID id) throws SQLException {
        try (var lock = connection.prepareStatement("select 1 from tracking.reports where id = ? for update")) {
            lock.setObject(1, id);
            try (var rows = lock.executeQuery()) {
                if (!rows.next()) throw HttpError.notFound("Signalement introuvable.");
            }
        }
        return report(connection, id);
    }

    private static void update(Connection connection, UUID id, String status, String resolution, UUID duplicateOf,
                               UUID assigneeId) throws SQLException {
        try (var update = connection.prepareStatement("""
                update tracking.reports set status = ?, resolution = ?, duplicate_of = ?, assignee_id = ?,
                    updated_at = clock_timestamp()
                where id = ?
                """)) {
            update.setString(1, status);
            update.setString(2, resolution);
            update.setObject(3, duplicateOf);
            update.setObject(4, assigneeId);
            update.setObject(5, id);
            update.executeUpdate();
        }
    }

    private static void touch(Connection connection, UUID id) throws SQLException {
        try (var update = connection.prepareStatement(
                "update tracking.reports set updated_at = clock_timestamp() where id = ?")) {
            update.setObject(1, id);
            update.executeUpdate();
        }
    }

    private static UUID event(Connection connection, UUID reportId, Viewer actor, String kind, String status,
                              String resolution, String text, boolean visible, UUID clientId) throws SQLException {
        try (var insert = connection.prepareStatement("""
                insert into tracking.report_events (report_id, author_id, author_role, kind, status, resolution, text,
                    visible_to_reporter, client_id, created_at)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?, clock_timestamp())
                returning id
                """)) {
            insert.setObject(1, reportId);
            insert.setObject(2, actor.id());
            insert.setString(3, actor.role());
            insert.setString(4, kind);
            insert.setString(5, status);
            insert.setString(6, resolution);
            insert.setString(7, text);
            insert.setBoolean(8, visible);
            insert.setObject(9, clientId);
            try (var rows = insert.executeQuery()) {
                rows.next();
                return rows.getObject(1, UUID.class);
            }
        }
    }

    /**
     * Avis au signaleur (catégorie « report »), un par événement (rejeu sans doublon) ; aucun avis à l'auteur de
     * l'action ni à un signaleur effacé. Lien : « Mes signalements », ou la fonctionnalité dans l'espace « Tests » pour
     * un retour de testeur.
     */
    static void avis(Connection connection, ReportRow report, UUID eventId, UUID actorId, String kind, String title,
                     String body) throws SQLException {
        if (report.reporterId() == null || report.reporterId().equals(actorId)) return;
        try (var insert = connection.prepareStatement("""
                insert into tracking.notifications (recipient_id, kind, title, body, link, source_event_id)
                values (?, ?, ?, ?, ?, ?) on conflict (recipient_id, source_event_id) do nothing
                """)) {
            insert.setObject(1, report.reporterId());
            insert.setString(2, kind);
            insert.setString(3, ExchangeRules.truncate(title, 120));
            insert.setString(4, ExchangeRules.truncate(body == null ? "" : body, 300));
            insert.setString(5, ReportRules.avisLink(report.id(), report.targetKind(), report.featureId()));
            insert.setObject(6, eventId);
            insert.executeUpdate();
        }
    }

    private static ReportRow row(ResultSet rows) throws SQLException {
        String anchorKind = rows.getString("anchor_kind");
        ExchangeRules.Anchor anchor = anchorKind == null ? null : new ExchangeRules.Anchor(anchorKind,
                rows.getString("anchor_ref"), rows.getObject("anchor_index", Integer.class), rows.getString("excerpt"));
        return new ReportRow(rows.getObject("id", UUID.class), rows.getLong("number"),
                rows.getObject("reporter_id", UUID.class), rows.getString("reporter_role"), rows.getString("category"),
                rows.getString("target_kind"), rows.getString("language_id"), rows.getString("level_code"),
                rows.getObject("track_version_id", UUID.class), rows.getString("activity_id"),
                rows.getString("activity_title"), anchor, rows.getString("excerpt"), rows.getString("context"),
                rows.getObject("session_id", UUID.class), rows.getObject("message_id", UUID.class),
                rows.getObject("question_message_id", UUID.class), rows.getString("screen"), rows.getString("technical"),
                rows.getString("text"), rows.getString("status"), rows.getString("resolution"),
                rows.getObject("duplicate_of", UUID.class), rows.getObject("duplicate_number", Long.class),
                rows.getObject("assignee_id", UUID.class), rows.getObject("created_at", OffsetDateTime.class),
                rows.getObject("updated_at", OffsetDateTime.class),
                rows.getObject("message_hidden_at", OffsetDateTime.class), rows.getBoolean("message_exists"),
                rows.getBoolean("unseen"), rows.getString("feature_id"), rows.getObject("peer_message_id", UUID.class),
                rows.getObject("wall_post_id", UUID.class), rows.getString("target_text"),
                rows.getObject("group_message_id", UUID.class));
    }

    private static int count(java.sql.PreparedStatement query) throws SQLException {
        try (var rows = query.executeQuery()) {
            rows.next();
            return rows.getInt(1);
        }
    }

    <T> T read(String operation, Work<T> work) {
        try (Connection connection = dataSource.getConnection()) {
            return work.run(connection);
        } catch (SQLException error) {
            LOG.errorf("Report database operation '%s' failed (SQLSTATE %s)", operation, error.getSQLState());
            throw HttpError.unavailable("Les signalements sont temporairement indisponibles.");
        }
    }

    <T> T transaction(String operation, Work<T> work) {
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
            LOG.errorf("Report database operation '%s' failed (SQLSTATE %s)", operation, error.getSQLState());
            throw HttpError.unavailable("Les signalements sont temporairement indisponibles.");
        }
    }
}

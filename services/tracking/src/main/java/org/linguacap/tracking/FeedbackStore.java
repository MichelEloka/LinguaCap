package org.linguacap.tracking;

import io.agroal.api.AgroalDataSource;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.math.BigDecimal;
import java.sql.Array;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.YearMonth;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;
import org.linguacap.tracking.FeedbackRules.Shown;

/**
 * Avis et notes (EVO-091) dans le schéma tracking : avis libres (débit du jour et idempotence par clientId sous un
 * verrou consultatif de l'auteur), notes (une par compte et par contenu, commentaire en avis lié, source de
 * l'invitation), note de recommandation, invitations à noter (décidées sous le verrou du compte : deux demandes
 * simultanées n'en montrent qu'une), boîte de réception de l'administration (réponse, « traité », réouverture) et avis à
 * l'auteur (catégorie « feedback »), écrits dans la transaction de l'action. Les droits sont décidés avant l'appel
 * (FeedbackRules).
 */
@ApplicationScoped
class FeedbackStore {
    private static final Logger LOG = Logger.getLogger(FeedbackStore.class);
    /** Avis, avec la note qu'il commente (kind rating) ou la note de recommandation (kind nps). */
    private static final String FEEDBACK_SELECT = """
            select f.id, f.number, f.author_id, f.author_role, f.test_account, f.kind, f.area, f.screen, f.text, f.status,
                   f.handled_at, f.handled_by, f.created_at, f.updated_at, r.target_kind, r.target_ref, r.target_title,
                   r.rating, r.reasons, n.score as nps_score
            from tracking.feedback f
            left join lateral (select x.target_kind, x.target_ref, x.target_title, x.rating, x.reasons
                               from tracking.ratings x where x.feedback_id = f.id
                               order by x.updated_at desc limit 1) r on true
            left join lateral (select y.score from tracking.nps_responses y where y.feedback_id = f.id
                               order by y.created_at desc limit 1) n on true
            """;
    private static final String RATING_SELECT = """
            select r.id, r.rater_id, r.rater_role, r.test_account, r.target_kind, r.target_ref, r.target_title, r.level_code,
                   r.language_id, r.track_version_id, r.rating, r.reasons, r.source, r.feedback_id, f.text as comment,
                   r.created_at, r.updated_at
            from tracking.ratings r left join tracking.feedback f on f.id = r.feedback_id
            """;

    @Inject AgroalDataSource dataSource;

    // --- Formes -------------------------------------------------------------------------------------------------

    /** Note commentée par un avis (kind rating). */
    record RatingLink(String targetKind, String targetRef, String targetTitle, int rating, List<String> reasons) {}

    /** Avis lu en base ; rating : note commentée, npsScore : note de recommandation commentée. */
    record FeedbackRow(UUID id, long number, UUID authorId, String authorRole, boolean testAccount, String kind,
                       String area, String screen, String text, String status, OffsetDateTime handledAt, UUID handledBy,
                       OffsetDateTime createdAt, OffsetDateTime updatedAt, RatingLink rating, Integer npsScore) {}

    /** Réponse (reply) ou « traité » (handled, texte facultatif) ; auteur null après son effacement. */
    record ReplyRow(UUID id, UUID feedbackId, UUID authorId, String kind, String text, OffsetDateTime createdAt) {}

    /** Note lue en base, avec le texte de l'avis lié (comment). */
    record RatingRow(UUID id, UUID raterId, String raterRole, boolean testAccount, String targetKind, String targetRef,
                     String targetTitle, String levelCode, String languageId, UUID trackVersionId, int rating,
                     List<String> reasons, String source, UUID feedbackId, String comment, OffsetDateTime createdAt,
                     OffsetDateTime updatedAt) {}

    record NpsRow(UUID id, int score, String comment, OffsetDateTime createdAt) {}

    /** Avis libre à enregistrer (app, feature), contrôlé par FeedbackRules. */
    record NewFeedback(UUID authorId, String authorRole, boolean testAccount, String kind, String area, String screen,
                       String text, UUID clientId) {}

    /** Note à enregistrer, contrôlée par FeedbackRules ; comment null : l'avis lié reste tel quel. */
    record NewRating(UUID raterId, String raterRole, boolean testAccount, String targetKind, String targetRef,
                     String title, String levelCode, String languageId, UUID trackVersionId, int rating,
                     List<String> reasons, String comment) {}

    record NewNps(UUID respondentId, String role, boolean testAccount, int score, String comment, UUID clientId) {}

    record Created(FeedbackRow item, boolean replay) {}

    record NpsCreated(NpsRow response, boolean replay) {}

    /**
     * Décision d'invitation ; promptKey : clé notée comme montrée, null si rien n'est montré ; retryAfter : quand la
     * redemander (EVO-127 : remise à plus tard, ou autre demande déjà faite ce jour-là), null sinon.
     */
    record Decision(boolean ask, String promptKey, OffsetDateTime retryAfter) {
        Decision(boolean ask, String promptKey) {
            this(ask, promptKey, null);
        }
    }

    /** « Plus tard » ou « Ne plus demander pour ceci » enregistré (EVO-127). */
    record Dismissal(String promptKey, String choice, OffsetDateTime retryAfter) {}

    record Counts(int fresh, int handled) {}

    /** Cloche de l'administration : avis à traiter, contenus en alerte (hors comptes de test). */
    record Todo(int fresh, int lowRated) {}

    /** Filtres de la boîte de réception (null : sans filtre). */
    record InboxFilter(String status, String kind, String role, String area, String targetKind) {}

    // --- Avis libres ----------------------------------------------------------------------------------------------

    Created create(NewFeedback feedback, OffsetDateTime now) {
        return transaction("create feedback", connection -> create(connection, feedback, now));
    }

    /**
     * Avis libre : sous le verrou de l'auteur, un clientId déjà reçu rend l'avis enregistré (replay, hors débit) ;
     * 5 avis libres par jour de Paris (le 6e : 409).
     */
    static Created create(Connection connection, NewFeedback feedback, OffsetDateTime now) throws SQLException {
        lockUser(connection, feedback.authorId());
        try (var query = connection.prepareStatement(
                "select id from tracking.feedback where author_id = ? and client_id = ?")) {
            query.setObject(1, feedback.authorId());
            query.setObject(2, feedback.clientId());
            try (var rows = query.executeQuery()) {
                if (rows.next()) return new Created(feedback(connection, rows.getObject(1, UUID.class)), true);
            }
        }
        try (var query = connection.prepareStatement("""
                select count(*) from tracking.feedback
                where author_id = ? and kind in ('app', 'feature') and created_at >= ?
                """)) {
            query.setObject(1, feedback.authorId());
            query.setObject(2, ExchangeRules.dayStart(now));
            ExchangeRules.checkRate(count(query), FeedbackRules.PER_DAY,
                    "Vous avez déjà donné 5 avis aujourd’hui : réessayez demain.");
        }
        UUID id = insertFeedback(connection, feedback.authorId(), feedback.authorRole(), feedback.testAccount(),
                feedback.kind(), feedback.area(), feedback.screen(), feedback.text(), feedback.clientId(), now);
        return new Created(feedback(connection, id), false);
    }

    private static UUID insertFeedback(Connection connection, UUID authorId, String role, boolean testAccount, String kind,
                                       String area, String screen, String text, UUID clientId, OffsetDateTime now)
            throws SQLException {
        try (var insert = connection.prepareStatement("""
                insert into tracking.feedback (author_id, author_role, test_account, kind, area, screen, text, client_id,
                    created_at, updated_at)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                returning id
                """)) {
            insert.setObject(1, authorId);
            insert.setString(2, role);
            insert.setBoolean(3, testAccount);
            insert.setString(4, kind);
            insert.setString(5, area);
            insert.setString(6, screen);
            insert.setString(7, text);
            insert.setObject(8, clientId);
            insert.setObject(9, now);
            insert.setObject(10, now);
            try (var rows = insert.executeQuery()) {
                rows.next();
                return rows.getObject(1, UUID.class);
            }
        }
    }

    // --- Lecture des avis -----------------------------------------------------------------------------------------

    FeedbackRow feedback(UUID id) {
        return read("read feedback", connection -> feedback(connection, id));
    }

    static FeedbackRow feedback(Connection connection, UUID id) throws SQLException {
        try (var query = connection.prepareStatement(FEEDBACK_SELECT + " where f.id = ?")) {
            query.setObject(1, id);
            List<FeedbackRow> found = feedbackRows(query);
            if (found.isEmpty()) throw HttpError.notFound("Avis introuvable.");
            return found.get(0);
        }
    }

    List<FeedbackRow> mine(UUID authorId, int limit) {
        return read("read own feedback", connection -> mine(connection, authorId, limit));
    }

    /** Avis de l'auteur, plus récents d'abord. */
    static List<FeedbackRow> mine(Connection connection, UUID authorId, int limit) throws SQLException {
        try (var query = connection.prepareStatement(FEEDBACK_SELECT
                + " where f.author_id = ? order by f.created_at desc, f.id desc limit ?")) {
            query.setObject(1, authorId);
            query.setInt(2, limit);
            return feedbackRows(query);
        }
    }

    List<FeedbackRow> inbox(InboxFilter filter, int limit) {
        return read("list feedback inbox", connection -> inbox(connection, filter, limit));
    }

    /** Boîte de réception de l'administration : avis filtrés, plus récents d'abord. */
    static List<FeedbackRow> inbox(Connection connection, InboxFilter filter, int limit) throws SQLException {
        List<Object> parameters = new ArrayList<>();
        String where = where(filter, true, parameters);
        try (var query = connection.prepareStatement(FEEDBACK_SELECT + " where " + where
                + " order by f.created_at desc, f.id desc limit ?")) {
            int index = bind(query, parameters);
            query.setInt(index, limit);
            return feedbackRows(query);
        }
    }

    Counts counts(InboxFilter filter) {
        return read("count feedback inbox", connection -> counts(connection, filter));
    }

    /** Avis à traiter et traités, sous les filtres de la boîte de réception autres que l'état. */
    static Counts counts(Connection connection, InboxFilter filter) throws SQLException {
        List<Object> parameters = new ArrayList<>();
        String where = where(filter, false, parameters);
        try (var query = connection.prepareStatement("""
                select count(*) filter (where f.status = 'new'), count(*) filter (where f.status = 'handled')
                from tracking.feedback f where""" + " " + where)) {
            bind(query, parameters);
            try (var rows = query.executeQuery()) {
                rows.next();
                return new Counts(rows.getInt(1), rows.getInt(2));
            }
        }
    }

    private static String where(InboxFilter filter, boolean status, List<Object> parameters) {
        StringBuilder where = new StringBuilder("true");
        if (status && filter.status() != null) {
            where.append(" and f.status = ?");
            parameters.add(filter.status());
        }
        if (filter.kind() != null) {
            where.append(" and f.kind = ?");
            parameters.add(filter.kind());
        }
        if (filter.role() != null) {
            where.append(" and f.author_role = ?");
            parameters.add(filter.role());
        }
        if (filter.area() != null) {
            where.append(" and f.area = ?");
            parameters.add(filter.area());
        }
        if (filter.targetKind() != null) {
            where.append(" and exists (select 1 from tracking.ratings t where t.feedback_id = f.id and t.target_kind = ?)");
            parameters.add(filter.targetKind());
        }
        return where.toString();
    }

    List<ReplyRow> replies(Collection<UUID> feedbackIds) {
        if (feedbackIds.isEmpty()) return List.of();
        return read("read feedback replies", connection -> replies(connection, feedbackIds));
    }

    /** Réponses et « traité » de ces avis, dans l'ordre. */
    static List<ReplyRow> replies(Connection connection, Collection<UUID> feedbackIds) throws SQLException {
        List<ReplyRow> replies = new ArrayList<>();
        if (feedbackIds.isEmpty()) return replies;
        try (var query = connection.prepareStatement("""
                select id, feedback_id, author_id, kind, text, created_at from tracking.feedback_replies
                where feedback_id = any(?) order by created_at, id
                """)) {
            query.setArray(1, connection.createArrayOf("uuid", new LinkedHashSet<>(feedbackIds).toArray()));
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    replies.add(new ReplyRow(rows.getObject("id", UUID.class), rows.getObject("feedback_id", UUID.class),
                            rows.getObject("author_id", UUID.class), rows.getString("kind"), rows.getString("text"),
                            rows.getObject("created_at", OffsetDateTime.class)));
                }
            }
        }
        return replies;
    }

    // --- Notes ----------------------------------------------------------------------------------------------------

    RatingRow saveRating(NewRating rating, OffsetDateTime now, int npsFirstDays) {
        return transaction("save rating", connection -> saveRating(connection, rating, now, npsFirstDays));
    }

    /**
     * Note d'un contenu, une par compte et par contenu, sous le verrou du compte : 100 écritures par jour de Paris (409
     * au-delà, rien n'est écrit) ; source « prompt » si une invitation à noter ce contenu, sans réponse, a été montrée dans
     * les 24 h (elle est alors notée comme suivie), sinon « manual » (une note déjà donnée garde sa source) ; un
     * commentaire crée l'avis lié (kind rating) ou le modifie, remis « à traiter » si son texte change ; sans commentaire,
     * l'avis lié reste tel quel.
     */
    static RatingRow saveRating(Connection connection, NewRating rating, OffsetDateTime now, int npsFirstDays)
            throws SQLException {
        lockUser(connection, rating.raterId());
        countRatingWrite(connection, rating.raterId(), now, npsFirstDays);
        UUID existingId = null;
        UUID feedbackId = null;
        String source = FeedbackRules.MANUAL;
        try (var query = connection.prepareStatement("""
                select id, feedback_id, source from tracking.ratings
                where rater_id = ? and target_kind = ? and target_ref = ? for update
                """)) {
            query.setObject(1, rating.raterId());
            query.setString(2, rating.targetKind());
            query.setString(3, rating.targetRef());
            try (var rows = query.executeQuery()) {
                if (rows.next()) {
                    existingId = rows.getObject("id", UUID.class);
                    feedbackId = rows.getObject("feedback_id", UUID.class);
                    source = rows.getString("source");
                }
            }
        }
        if (answerPrompt(connection, rating.raterId(), FeedbackRules.promptKey(rating.targetKind(), rating.targetRef()),
                FeedbackRules.answerPattern(rating.targetKind(), rating.targetRef()), now)) {
            source = FeedbackRules.PROMPT;
        }
        if (rating.comment() != null) {
            if (feedbackId == null) {
                feedbackId = insertFeedback(connection, rating.raterId(), rating.raterRole(), rating.testAccount(),
                        FeedbackRules.RATING, null, null, rating.comment(), UUID.randomUUID(), now);
            } else {
                try (var update = connection.prepareStatement("""
                        update tracking.feedback set text = ?, status = 'new', handled_at = null, handled_by = null,
                            updated_at = ?
                        where id = ? and text <> ?
                        """)) {
                    update.setString(1, rating.comment());
                    update.setObject(2, now);
                    update.setObject(3, feedbackId);
                    update.setString(4, rating.comment());
                    update.executeUpdate();
                }
            }
        }
        Array reasons = connection.createArrayOf("text", rating.reasons().toArray());
        if (existingId == null) {
            try (var insert = connection.prepareStatement("""
                    insert into tracking.ratings (rater_id, rater_role, test_account, target_kind, target_ref, target_title,
                        language_id, level_code, track_version_id, rating, reasons, source, feedback_id, created_at,
                        updated_at)
                    values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    returning id
                    """)) {
                int index = 1;
                insert.setObject(index++, rating.raterId());
                insert.setString(index++, rating.raterRole());
                insert.setBoolean(index++, rating.testAccount());
                insert.setString(index++, rating.targetKind());
                insert.setString(index++, rating.targetRef());
                insert.setString(index++, rating.title());
                insert.setString(index++, rating.languageId());
                insert.setString(index++, rating.levelCode());
                insert.setObject(index++, rating.trackVersionId());
                insert.setInt(index++, rating.rating());
                insert.setArray(index++, reasons);
                insert.setString(index++, source);
                insert.setObject(index++, feedbackId);
                insert.setObject(index++, now);
                insert.setObject(index, now);
                try (var rows = insert.executeQuery()) {
                    rows.next();
                    existingId = rows.getObject(1, UUID.class);
                }
            }
        } else {
            try (var update = connection.prepareStatement("""
                    update tracking.ratings set rater_role = ?, test_account = ?, target_title = ?,
                        language_id = coalesce(?::text, language_id), level_code = coalesce(?::text, level_code),
                        track_version_id = coalesce(?::uuid, track_version_id), rating = ?, reasons = ?, source = ?,
                        feedback_id = ?, updated_at = ?
                    where id = ?
                    """)) {
                int index = 1;
                update.setString(index++, rating.raterRole());
                update.setBoolean(index++, rating.testAccount());
                update.setString(index++, rating.title());
                update.setString(index++, rating.languageId());
                update.setString(index++, rating.levelCode());
                update.setObject(index++, rating.trackVersionId());
                update.setInt(index++, rating.rating());
                update.setArray(index++, reasons);
                update.setString(index++, source);
                update.setObject(index++, feedbackId);
                update.setObject(index++, now);
                update.setObject(index, existingId);
                update.executeUpdate();
            }
        }
        return rating(connection, existingId);
    }

    /**
     * Écriture de note comptée pour le jour de Paris (état du compte créé au besoin : première visite maintenant,
     * recommandation dans N jours) ; au-delà de 100, 409 et la transaction est annulée.
     */
    private static void countRatingWrite(Connection connection, UUID userId, OffsetDateTime now, int npsFirstDays)
            throws SQLException {
        try (var upsert = connection.prepareStatement("""
                insert into tracking.feedback_states as s (user_id, first_seen_at, nps_next_at, ratings_day, ratings_written)
                values (?, ?, ?, ?, 1)
                on conflict (user_id) do update
                set ratings_written = case when s.ratings_day = excluded.ratings_day then s.ratings_written + 1 else 1 end,
                    ratings_day = excluded.ratings_day
                returning ratings_written
                """)) {
            upsert.setObject(1, userId);
            upsert.setObject(2, now);
            upsert.setObject(3, now.plusDays(Math.max(0, npsFirstDays)));
            upsert.setObject(4, FeedbackRules.parisDay(now));
            ExchangeRules.checkRate(count(upsert) - 1, FeedbackRules.RATINGS_PER_DAY,
                    "Vous avez déjà enregistré 100 notes aujourd’hui : réessayez demain.");
        }
    }

    /**
     * Invitation à noter ce contenu montrée dans les 24 h et sans réponse : notée comme suivie (vrai si elle existait) ;
     * {@code pattern} : demandes du jour auxquelles la note répond aussi (fin de séance, fin de jeu : EVO-127).
     */
    private static boolean answerPrompt(Connection connection, UUID userId, String key, String pattern, OffsetDateTime now)
            throws SQLException {
        try (var update = connection.prepareStatement("""
                update tracking.feedback_prompts set answered_at = ?, postponed_until = null
                where user_id = ? and (prompt_key = ? or prompt_key like ?) and answered_at is null and shown_at > ?
                """)) {
            update.setObject(1, now);
            update.setObject(2, userId);
            update.setString(3, key);
            update.setString(4, pattern == null ? key : pattern);
            update.setObject(5, now.minus(FeedbackRules.PROMPT_ANSWER_WINDOW));
            return update.executeUpdate() > 0;
        }
    }

    static RatingRow rating(Connection connection, UUID id) throws SQLException {
        try (var query = connection.prepareStatement(RATING_SELECT + " where r.id = ?")) {
            query.setObject(1, id);
            List<RatingRow> found = ratingRows(query);
            if (found.isEmpty()) throw HttpError.notFound("Note introuvable.");
            return found.get(0);
        }
    }

    List<RatingRow> ratingsOf(UUID raterId, int limit) {
        return read("read own ratings", connection -> ratingsOf(connection, raterId, limit));
    }

    /** Notes du compte, plus récemment modifiées d'abord. */
    static List<RatingRow> ratingsOf(Connection connection, UUID raterId, int limit) throws SQLException {
        try (var query = connection.prepareStatement(RATING_SELECT
                + " where r.rater_id = ? order by r.updated_at desc, r.id desc limit ?")) {
            query.setObject(1, raterId);
            query.setInt(2, limit);
            return ratingRows(query);
        }
    }

    List<RatingRow> ratingsFor(String targetKind, String targetRef, int limit) {
        return read("list ratings", connection -> ratingsFor(connection, targetKind, targetRef, limit));
    }

    /** Notes d'un contenu (administration), plus récemment modifiées d'abord. */
    static List<RatingRow> ratingsFor(Connection connection, String targetKind, String targetRef, int limit)
            throws SQLException {
        try (var query = connection.prepareStatement(RATING_SELECT
                + " where r.target_kind = ? and r.target_ref = ? order by r.updated_at desc, r.id desc limit ?")) {
            query.setString(1, targetKind);
            query.setString(2, targetRef);
            query.setInt(3, limit);
            return ratingRows(query);
        }
    }

    List<FeedbackKpis.RatingFact> ratingFacts(String targetKind, String targetRef) {
        return read("summarize ratings", connection -> ratingFacts(connection, targetKind, targetRef));
    }

    /** Toutes les notes d'un contenu (synthèse), ou toutes les notes (targetKind null : indicateurs). */
    static List<FeedbackKpis.RatingFact> ratingFacts(Connection connection, String targetKind, String targetRef)
            throws SQLException {
        String sql = """
                select rater_id, rater_role, test_account, target_kind, target_ref, target_title, level_code, rating, reasons,
                       updated_at
                from tracking.ratings
                """ + (targetKind == null ? "" : " where target_kind = ? and target_ref = ?");
        List<FeedbackKpis.RatingFact> facts = new ArrayList<>();
        try (var query = connection.prepareStatement(sql)) {
            if (targetKind != null) {
                query.setString(1, targetKind);
                query.setString(2, targetRef);
            }
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    facts.add(new FeedbackKpis.RatingFact(rows.getObject("rater_id", UUID.class),
                            rows.getString("rater_role"), rows.getBoolean("test_account"), rows.getString("target_kind"),
                            rows.getString("target_ref"), rows.getString("target_title"), rows.getString("level_code"),
                            rows.getInt("rating"), strings(rows, "reasons"),
                            rows.getObject("updated_at", OffsetDateTime.class)));
                }
            }
        }
        return facts;
    }

    // --- Invitations à noter --------------------------------------------------------------------------------------

    Decision claim(UUID userId, String role, String targetKind, String targetRef, OffsetDateTime now, int npsFirstDays) {
        return claim(userId, role, targetKind, targetRef, null, null, now, npsFirstDays);
    }

    Decision claim(UUID userId, String role, String targetKind, String targetRef, String occasion, String game,
                   OffsetDateTime now, int npsFirstDays) {
        return transaction("claim feedback prompt",
                connection -> claim(connection, userId, role, targetKind, targetRef, occasion, game, now, npsFirstDays));
    }

    static Decision claim(Connection connection, UUID userId, String role, String targetKind, String targetRef,
                          OffsetDateTime requestedAt, int npsFirstDays) throws SQLException {
        return claim(connection, userId, role, targetKind, targetRef, null, null, requestedAt, npsFirstDays);
    }

    /**
     * Invitation à noter (ou note de recommandation, targetKind nps) décidée sous le verrou du compte : deux demandes
     * simultanées n'en montrent qu'une. {@code ask} : l'invitation est notée comme montrée (recommandation : la suivante
     * dans 90 jours) ; un refus n'ajoute aucune invitation. La première demande de la note de recommandation retient la
     * première visite du compte (recommandation dans N jours).
     *
     * <p>Avis facultatifs (EVO-127) : avec un moment ({@code occasion}), règles de {@link FeedbackRules#decideOccasion} ;
     * sans moment, règles d'origine ; dans les deux cas, ce que le compte a retiré (« Ne plus demander pour ceci ») n'est
     * plus demandé et une invitation remise à plus tard revient à sa date ({@code retryAfter} sinon). Une invitation
     * reposée reprend sa ligne (montrée maintenant, plus de date de retour).
     *
     * <p>L'heure est ramenée à la microseconde, la précision de la base : sinon une échéance écrite à l'instant (N = 0)
     * relue arrondie pourrait paraître encore à venir.
     */
    static Decision claim(Connection connection, UUID userId, String role, String targetKind, String targetRef,
                          String occasion, String game, OffsetDateTime requestedAt, int npsFirstDays) throws SQLException {
        OffsetDateTime now = requestedAt.truncatedTo(ChronoUnit.MICROS);
        lockUser(connection, userId);
        if (!FeedbackRules.NPS.equals(targetKind)) {
            Set<String> declined = declined(connection, userId);
            String key = occasion == null ? FeedbackRules.promptKey(targetKind, targetRef)
                    : FeedbackRules.occasionKey(occasion, targetKind, targetRef, game, now);
            List<Shown> history = history(connection, userId, key);
            boolean rated = rated(connection, userId, targetKind, targetRef);
            FeedbackRules.Outcome outcome = occasion == null
                    ? FeedbackRules.decideLegacy(history, declined, targetKind, targetRef, role, rated, now)
                    : FeedbackRules.decideOccasion(history, declined, occasion, key, targetKind, targetRef, role, rated, now);
            if (!outcome.ask()) return new Decision(false, null, outcome.retryAfter());
            try (var upsert = connection.prepareStatement("""
                    insert into tracking.feedback_prompts (user_id, prompt_key, shown_at) values (?, ?, ?)
                    on conflict (user_id, prompt_key) do update set shown_at = excluded.shown_at, postponed_until = null
                    where tracking.feedback_prompts.answered_at is null and tracking.feedback_prompts.declined_at is null
                    """)) {
                upsert.setObject(1, userId);
                upsert.setString(2, key);
                upsert.setObject(3, now);
                upsert.executeUpdate();
            }
            return new Decision(true, key, null);
        }
        if (declined(connection, userId).contains(FeedbackRules.NPS)) return new Decision(false, null);
        try (var insert = connection.prepareStatement("""
                insert into tracking.feedback_states (user_id, first_seen_at, nps_next_at) values (?, ?, ?)
                on conflict (user_id) do nothing
                """)) {
            insert.setObject(1, userId);
            insert.setObject(2, now);
            insert.setObject(3, now.plusDays(Math.max(0, npsFirstDays)));
            insert.executeUpdate();
        }
        String key = FeedbackRules.npsKey(now);
        List<Shown> history = history(connection, userId, key);
        OffsetDateTime nextAt;
        try (var query = connection.prepareStatement(
                "select nps_next_at from tracking.feedback_states where user_id = ?")) {
            query.setObject(1, userId);
            try (var rows = query.executeQuery()) {
                nextAt = rows.next() ? rows.getObject(1, OffsetDateTime.class) : null;
            }
        }
        if (!FeedbackRules.decideNps(history, role, nextAt, lastNps(connection, userId), now)) return new Decision(false, null);
        try (var insert = connection.prepareStatement("""
                insert into tracking.feedback_prompts (user_id, prompt_key, shown_at) values (?, ?, ?)
                on conflict (user_id, prompt_key) do nothing
                """)) {
            insert.setObject(1, userId);
            insert.setString(2, key);
            insert.setObject(3, now);
            insert.executeUpdate();
        }
        try (var update = connection.prepareStatement(
                "update tracking.feedback_states set nps_next_at = ? where user_id = ?")) {
            update.setObject(1, now.plus(FeedbackRules.NPS_EVERY));
            update.setObject(2, userId);
            update.executeUpdate();
        }
        return new Decision(true, key);
    }

    /** Le compte a-t-il déjà noté ce contenu ? */
    private static boolean rated(Connection connection, UUID userId, String targetKind, String targetRef) throws SQLException {
        try (var query = connection.prepareStatement("""
                select exists (select 1 from tracking.ratings where rater_id = ? and target_kind = ? and target_ref = ?)
                """)) {
            query.setObject(1, userId);
            query.setString(2, targetKind);
            query.setString(3, targetRef);
            try (var rows = query.executeQuery()) {
                rows.next();
                return rows.getBoolean(1);
            }
        }
    }

    /** Sujets retirés par « Ne plus demander pour ceci » (EVO-127). */
    static Set<String> declined(Connection connection, UUID userId) throws SQLException {
        try (var query = connection.prepareStatement("select declined from tracking.feedback_states where user_id = ?")) {
            query.setObject(1, userId);
            try (var rows = query.executeQuery()) {
                return rows.next() ? Set.copyOf(strings(rows, "declined")) : Set.of();
            }
        }
    }

    Dismissal dismiss(UUID userId, String key, String choice, OffsetDateTime now, int npsFirstDays) {
        return transaction("dismiss feedback prompt", connection -> dismiss(connection, userId, key, choice, now, npsFirstDays));
    }

    /**
     * « Plus tard » ou « Ne plus demander pour ceci » sur une invitation montrée au compte (404 sinon), sous son verrou.
     * Plus tard : retour dans trois jours (une demande du jour n'a pas de retour) ; ne plus demander : le sujet est retiré
     * (fins de séance, un jeu, ce contenu ou la recommandation), 500 sujets au plus. Rejouer le même choix ne change rien.
     */
    static Dismissal dismiss(Connection connection, UUID userId, String key, String choice, OffsetDateTime requestedAt,
                             int npsFirstDays) throws SQLException {
        OffsetDateTime now = requestedAt.truncatedTo(ChronoUnit.MICROS);
        lockUser(connection, userId);
        boolean exists;
        try (var query = connection.prepareStatement(
                "select 1 from tracking.feedback_prompts where user_id = ? and prompt_key = ?")) {
            query.setObject(1, userId);
            query.setString(2, key);
            try (var rows = query.executeQuery()) {
                exists = rows.next();
            }
        }
        if (!exists) throw HttpError.notFound("Invitation introuvable.");
        if (FeedbackRules.LATER.equals(choice)) {
            OffsetDateTime until = FeedbackRules.postponedUntil(key, now);
            try (var update = connection.prepareStatement("""
                    update tracking.feedback_prompts set postponed_until = ?
                    where user_id = ? and prompt_key = ? and answered_at is null and declined_at is null
                    """)) {
                update.setObject(1, until);
                update.setObject(2, userId);
                update.setString(3, key);
                update.executeUpdate();
            }
            return new Dismissal(key, choice, until);
        }
        try (var update = connection.prepareStatement("""
                update tracking.feedback_prompts set declined_at = coalesce(declined_at, ?), postponed_until = null
                where user_id = ? and prompt_key = ?
                """)) {
            update.setObject(1, now);
            update.setObject(2, userId);
            update.setString(3, key);
            update.executeUpdate();
        }
        String subject = FeedbackRules.declineSubject(key);
        Set<String> declined = declined(connection, userId);
        if (!declined.contains(subject)) {
            ExchangeRules.checkRate(declined.size(), FeedbackRules.DECLINED_MAX,
                    "Trop de demandes retirées : elles ne sont plus comptées.");
            try (var upsert = connection.prepareStatement("""
                    insert into tracking.feedback_states as s (user_id, first_seen_at, nps_next_at, declined)
                    values (?, ?, ?, array[?::text])
                    on conflict (user_id) do update set declined = array_append(s.declined, ?::text)
                    """)) {
                upsert.setObject(1, userId);
                upsert.setObject(2, now);
                upsert.setObject(3, now.plusDays(Math.max(0, npsFirstDays)));
                upsert.setString(4, subject);
                upsert.setString(5, subject);
                upsert.executeUpdate();
            }
        }
        return new Dismissal(key, choice, null);
    }

    /** Invitations du compte : les 200 plus récentes et celle de cette clé (montrée une fois au plus). */
    static List<Shown> history(Connection connection, UUID userId, String key) throws SQLException {
        List<Shown> history = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                (select prompt_key, shown_at, answered_at, postponed_until, declined_at from tracking.feedback_prompts
                 where user_id = ? order by shown_at desc limit 200)
                union
                (select prompt_key, shown_at, answered_at, postponed_until, declined_at from tracking.feedback_prompts
                 where user_id = ? and prompt_key = ?)
                """)) {
            query.setObject(1, userId);
            query.setObject(2, userId);
            query.setString(3, key);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    history.add(new Shown(rows.getString("prompt_key"), rows.getObject("shown_at", OffsetDateTime.class),
                            rows.getObject("answered_at", OffsetDateTime.class),
                            rows.getObject("postponed_until", OffsetDateTime.class),
                            rows.getObject("declined_at", OffsetDateTime.class)));
                }
            }
        }
        return history;
    }

    // --- Note de recommandation -----------------------------------------------------------------------------------

    NpsCreated nps(NewNps response, OffsetDateTime now) {
        return transaction("save nps", connection -> nps(connection, response, now));
    }

    /**
     * Réponse à « Recommanderiez-vous LinguaKarl ? » sous le verrou du compte : un clientId déjà reçu rend la réponse
     * enregistrée ; 409 si une réponse date de moins de 80 jours ; un commentaire crée un avis (kind nps) ; l'invitation
     * montrée dans les 24 h est notée comme suivie.
     */
    static NpsCreated nps(Connection connection, NewNps response, OffsetDateTime now) throws SQLException {
        lockUser(connection, response.respondentId());
        try (var query = connection.prepareStatement(
                "select id from tracking.nps_responses where respondent_id = ? and client_id = ?")) {
            query.setObject(1, response.respondentId());
            query.setObject(2, response.clientId());
            try (var rows = query.executeQuery()) {
                if (rows.next()) return new NpsCreated(npsRow(connection, rows.getObject(1, UUID.class)), true);
            }
        }
        OffsetDateTime last = lastNps(connection, response.respondentId());
        if (last != null && last.isAfter(now.minus(FeedbackRules.NPS_QUIET))) {
            throw HttpError.conflict("Vous avez déjà répondu récemment : merci !");
        }
        UUID feedbackId = response.comment() == null ? null : insertFeedback(connection, response.respondentId(),
                response.role(), response.testAccount(), FeedbackRules.NPS, null, null, response.comment(),
                UUID.randomUUID(), now);
        UUID id;
        try (var insert = connection.prepareStatement("""
                insert into tracking.nps_responses (respondent_id, respondent_role, test_account, score, feedback_id,
                    client_id, created_at)
                values (?, ?, ?, ?, ?, ?, ?)
                returning id
                """)) {
            insert.setObject(1, response.respondentId());
            insert.setString(2, response.role());
            insert.setBoolean(3, response.testAccount());
            insert.setInt(4, response.score());
            insert.setObject(5, feedbackId);
            insert.setObject(6, response.clientId());
            insert.setObject(7, now);
            try (var rows = insert.executeQuery()) {
                rows.next();
                id = rows.getObject(1, UUID.class);
            }
        }
        try (var update = connection.prepareStatement("""
                update tracking.feedback_prompts set answered_at = ?
                where user_id = ? and prompt_key like 'nps:%' and answered_at is null and shown_at > ?
                """)) {
            update.setObject(1, now);
            update.setObject(2, response.respondentId());
            update.setObject(3, now.minus(FeedbackRules.PROMPT_ANSWER_WINDOW));
            update.executeUpdate();
        }
        return new NpsCreated(npsRow(connection, id), false);
    }

    private static NpsRow npsRow(Connection connection, UUID id) throws SQLException {
        try (var query = connection.prepareStatement("""
                select n.id, n.score, f.text, n.created_at from tracking.nps_responses n
                left join tracking.feedback f on f.id = n.feedback_id where n.id = ?
                """)) {
            query.setObject(1, id);
            try (var rows = query.executeQuery()) {
                rows.next();
                return new NpsRow(rows.getObject(1, UUID.class), rows.getInt(2), rows.getString(3),
                        rows.getObject(4, OffsetDateTime.class));
            }
        }
    }

    OffsetDateTime lastNps(UUID userId) {
        return read("read last nps", connection -> lastNps(connection, userId));
    }

    /** Dernière réponse du compte à la note de recommandation, ou null. */
    static OffsetDateTime lastNps(Connection connection, UUID userId) throws SQLException {
        try (var query = connection.prepareStatement(
                "select max(created_at) from tracking.nps_responses where respondent_id = ?")) {
            query.setObject(1, userId);
            try (var rows = query.executeQuery()) {
                rows.next();
                return rows.getObject(1, OffsetDateTime.class);
            }
        }
    }

    // --- Traitement par l'administration ----------------------------------------------------------------------------

    /** Réponse enregistrée ou rejouée (même clientId : rien de plus, ni avis). */
    record Replied(FeedbackRow item, boolean replay) {}

    Replied reply(UUID id, UUID actorId, String text, UUID clientId, OffsetDateTime now) {
        return transaction("reply to feedback", connection -> reply(connection, id, actorId, text, clientId, now));
    }

    /** Réponse visible de l'auteur (signée « L'équipe LinguaKarl » pour lui) ; avis feedback_answered à l'auteur. */
    static Replied reply(Connection connection, UUID id, UUID actorId, String text, UUID clientId, OffsetDateTime now)
            throws SQLException {
        FeedbackRow row = locked(connection, id);
        try (var query = connection.prepareStatement(
                "select 1 from tracking.feedback_replies where feedback_id = ? and client_id = ?")) {
            query.setObject(1, id);
            query.setObject(2, clientId);
            try (var rows = query.executeQuery()) {
                if (rows.next()) return new Replied(row, true);
            }
        }
        UUID replyId = insertReply(connection, id, actorId, FeedbackRules.REPLY, text, clientId, now);
        touch(connection, id, now);
        notice(connection, row, replyId, actorId, FeedbackRules.ANSWERED, FeedbackRules.ANSWERED_TITLE,
                ExchangeRules.preview(text));
        // Journal de l'administration (EVO-099) : la réponse, jamais son texte.
        SchoolStore.own(connection, actorId, JournalRules.FEEDBACK_ANSWERED, null, null, null, false);
        return new Replied(feedback(connection, id), false);
    }

    FeedbackRow handle(UUID id, UUID actorId, String text, OffsetDateTime now) {
        return transaction("handle feedback", connection -> handle(connection, id, actorId, text, now));
    }

    /** « Traité » (409 s'il l'est déjà), note facultative ; avis feedback_handled « Vous avez dit, nous avons fait ». */
    static FeedbackRow handle(Connection connection, UUID id, UUID actorId, String text, OffsetDateTime now)
            throws SQLException {
        FeedbackRow row = locked(connection, id);
        FeedbackRules.requireNew(row.status());
        try (var update = connection.prepareStatement("""
                update tracking.feedback set status = 'handled', handled_at = ?, handled_by = ?, updated_at = ? where id = ?
                """)) {
            update.setObject(1, now);
            update.setObject(2, actorId);
            update.setObject(3, now);
            update.setObject(4, id);
            update.executeUpdate();
        }
        UUID replyId = insertReply(connection, id, actorId, FeedbackRules.HANDLED, text, null, now);
        notice(connection, row, replyId, actorId, FeedbackRules.HANDLED_NOTICE, FeedbackRules.HANDLED_TITLE,
                FeedbackRules.handledBody(text));
        SchoolStore.own(connection, actorId, JournalRules.FEEDBACK_HANDLED, null, null, null, false);
        return feedback(connection, id);
    }

    FeedbackRow reopen(UUID id, OffsetDateTime now) {
        return transaction("reopen feedback", connection -> reopen(connection, id, now));
    }

    /** Remis « à traiter » (409 s'il l'est déjà), sans avis à l'auteur. */
    static FeedbackRow reopen(Connection connection, UUID id, OffsetDateTime now) throws SQLException {
        FeedbackRow row = locked(connection, id);
        FeedbackRules.requireHandled(row.status());
        try (var update = connection.prepareStatement("""
                update tracking.feedback set status = 'new', handled_at = null, handled_by = null, updated_at = ? where id = ?
                """)) {
            update.setObject(1, now);
            update.setObject(2, id);
            update.executeUpdate();
        }
        return feedback(connection, id);
    }

    private static UUID insertReply(Connection connection, UUID feedbackId, UUID authorId, String kind, String text,
                                    UUID clientId, OffsetDateTime now) throws SQLException {
        try (var insert = connection.prepareStatement("""
                insert into tracking.feedback_replies (feedback_id, author_id, kind, text, client_id, created_at)
                values (?, ?, ?, ?, ?, ?)
                returning id
                """)) {
            insert.setObject(1, feedbackId);
            insert.setObject(2, authorId);
            insert.setString(3, kind);
            insert.setString(4, text);
            insert.setObject(5, clientId);
            insert.setObject(6, now);
            try (var rows = insert.executeQuery()) {
                rows.next();
                return rows.getObject(1, UUID.class);
            }
        }
    }

    private static void touch(Connection connection, UUID id, OffsetDateTime now) throws SQLException {
        try (var update = connection.prepareStatement("update tracking.feedback set updated_at = ? where id = ?")) {
            update.setObject(1, now);
            update.setObject(2, id);
            update.executeUpdate();
        }
    }

    /**
     * Avis à l'auteur (catégorie « feedback »), un par réponse (rejeu sans doublon) ; jamais à l'administrateur qui agit.
     * Lien : « Mes retours », l'avis ouvert.
     */
    static void notice(Connection connection, FeedbackRow row, UUID sourceId, UUID actorId, String kind, String title,
                       String body) throws SQLException {
        if (row.authorId() == null || row.authorId().equals(actorId)) return;
        try (var insert = connection.prepareStatement("""
                insert into tracking.notifications (recipient_id, kind, title, body, link, source_event_id)
                values (?, ?, ?, ?, ?, ?) on conflict (recipient_id, source_event_id) do nothing
                """)) {
            insert.setObject(1, row.authorId());
            insert.setString(2, kind);
            insert.setString(3, ExchangeRules.truncate(title, 120));
            insert.setString(4, ExchangeRules.truncate(body == null ? "" : body, 300));
            insert.setString(5, FeedbackRules.link(row.id()));
            insert.setObject(6, sourceId);
            insert.executeUpdate();
        }
    }

    private static FeedbackRow locked(Connection connection, UUID id) throws SQLException {
        try (var lock = connection.prepareStatement("select 1 from tracking.feedback where id = ? for update")) {
            lock.setObject(1, id);
            try (var rows = lock.executeQuery()) {
                if (!rows.next()) throw HttpError.notFound("Avis introuvable.");
            }
        }
        return feedback(connection, id);
    }

    // --- Cloche et indicateurs ------------------------------------------------------------------------------------

    Todo todo() {
        return read("count feedback to handle", FeedbackStore::todo);
    }

    /**
     * Cloche de l'administration : avis à traiter (comptes de test compris : ils sont à lire) et contenus en alerte
     * (toutes périodes, notes des comptes de test exclues d'après le drapeau de chaque ligne).
     */
    static Todo todo(Connection connection) throws SQLException {
        try (var query = connection.prepareStatement("""
                select (select count(*) from tracking.feedback where status = 'new'),
                       (select count(*) from (select 1 from tracking.ratings where not test_account
                                              group by target_kind, target_ref
                                              having count(*) >= ? and avg(rating) < ?::numeric) low)
                """)) {
            query.setInt(1, FeedbackRules.LOW_MIN_COUNT);
            query.setBigDecimal(2, BigDecimal.valueOf(FeedbackRules.LOW_BELOW));
            try (var rows = query.executeQuery()) {
                rows.next();
                return new Todo(rows.getInt(1), rows.getInt(2));
            }
        }
    }

    FeedbackKpis.Kpis kpis(FeedbackKpis.Filters filters, Set<UUID> testIds) {
        return read("compute feedback kpis", connection -> kpis(connection, filters, testIds));
    }

    /**
     * Indicateurs : toutes les notes (contenus en alerte, toutes périodes), avis de la période avec leur première
     * réponse, réponses de recommandation de la période et des 12 mois de la tendance, invitations de la période.
     */
    static FeedbackKpis.Kpis kpis(Connection connection, FeedbackKpis.Filters filters, Set<UUID> testIds)
            throws SQLException {
        OffsetDateTime start = filters.from().atStartOfDay(ExchangeRules.PILOT_ZONE).toOffsetDateTime();
        OffsetDateTime end = filters.to().plusDays(1).atStartOfDay(ExchangeRules.PILOT_ZONE).toOffsetDateTime();
        LocalDate trendStart = YearMonth.from(filters.to()).minusMonths(11).atDay(1);
        OffsetDateTime npsStart = trendStart.isBefore(filters.from())
                ? trendStart.atStartOfDay(ExchangeRules.PILOT_ZONE).toOffsetDateTime() : start;
        List<FeedbackKpis.FeedbackFact> feedback = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select f.author_id, f.author_role, f.test_account, f.kind, f.area, f.status, f.created_at,
                       (select min(r.created_at) from tracking.feedback_replies r
                        where r.feedback_id = f.id and r.kind = 'reply') as first_reply_at
                from tracking.feedback f where f.created_at >= ? and f.created_at < ?
                """)) {
            query.setObject(1, start);
            query.setObject(2, end);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    feedback.add(new FeedbackKpis.FeedbackFact(rows.getObject("author_id", UUID.class),
                            rows.getString("author_role"), rows.getBoolean("test_account"), rows.getString("kind"),
                            rows.getString("area"), rows.getString("status"),
                            rows.getObject("created_at", OffsetDateTime.class),
                            rows.getObject("first_reply_at", OffsetDateTime.class)));
                }
            }
        }
        List<FeedbackKpis.NpsFact> nps = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select respondent_id, respondent_role, test_account, score, created_at from tracking.nps_responses
                where created_at >= ? and created_at < ?
                """)) {
            query.setObject(1, npsStart);
            query.setObject(2, end);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    nps.add(new FeedbackKpis.NpsFact(rows.getObject("respondent_id", UUID.class),
                            rows.getString("respondent_role"), rows.getBoolean("test_account"), rows.getInt("score"),
                            rows.getObject("created_at", OffsetDateTime.class)));
                }
            }
        }
        List<FeedbackKpis.PromptFact> prompts = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                select user_id, prompt_key, shown_at, answered_at from tracking.feedback_prompts
                where shown_at >= ? and shown_at < ?
                """)) {
            query.setObject(1, start);
            query.setObject(2, end);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    prompts.add(new FeedbackKpis.PromptFact(rows.getObject("user_id", UUID.class),
                            rows.getString("prompt_key"), rows.getObject("shown_at", OffsetDateTime.class),
                            rows.getObject("answered_at", OffsetDateTime.class)));
                }
            }
        }
        return FeedbackKpis.compute(filters, ratingFacts(connection, null, null), feedback, nps, prompts, testIds);
    }

    // --- Aides ----------------------------------------------------------------------------------------------------

    /** Verrou consultatif du compte : sérialise ses avis, ses notes, ses invitations et sa recommandation. */
    static void lockUser(Connection connection, UUID userId) throws SQLException {
        ExchangeStore.lock(connection, "tracking.feedback:" + userId);
    }

    private static List<FeedbackRow> feedbackRows(PreparedStatement query) throws SQLException {
        List<FeedbackRow> found = new ArrayList<>();
        try (var rows = query.executeQuery()) {
            while (rows.next()) {
                String targetKind = rows.getString("target_kind");
                RatingLink link = targetKind == null ? null : new RatingLink(targetKind, rows.getString("target_ref"),
                        rows.getString("target_title"), rows.getInt("rating"), strings(rows, "reasons"));
                found.add(new FeedbackRow(rows.getObject("id", UUID.class), rows.getLong("number"),
                        rows.getObject("author_id", UUID.class), rows.getString("author_role"),
                        rows.getBoolean("test_account"), rows.getString("kind"), rows.getString("area"),
                        rows.getString("screen"), rows.getString("text"), rows.getString("status"),
                        rows.getObject("handled_at", OffsetDateTime.class), rows.getObject("handled_by", UUID.class),
                        rows.getObject("created_at", OffsetDateTime.class), rows.getObject("updated_at", OffsetDateTime.class),
                        link, rows.getObject("nps_score", Integer.class)));
            }
        }
        return found;
    }

    private static List<RatingRow> ratingRows(PreparedStatement query) throws SQLException {
        List<RatingRow> found = new ArrayList<>();
        try (var rows = query.executeQuery()) {
            while (rows.next()) {
                found.add(new RatingRow(rows.getObject("id", UUID.class), rows.getObject("rater_id", UUID.class),
                        rows.getString("rater_role"), rows.getBoolean("test_account"), rows.getString("target_kind"),
                        rows.getString("target_ref"), rows.getString("target_title"), rows.getString("level_code"),
                        rows.getString("language_id"), rows.getObject("track_version_id", UUID.class),
                        rows.getInt("rating"), strings(rows, "reasons"), rows.getString("source"),
                        rows.getObject("feedback_id", UUID.class), rows.getString("comment"),
                        rows.getObject("created_at", OffsetDateTime.class),
                        rows.getObject("updated_at", OffsetDateTime.class)));
            }
        }
        return found;
    }

    /** Tableau text[] lu en liste (vide si null). */
    static List<String> strings(ResultSet rows, String column) throws SQLException {
        Array array = rows.getArray(column);
        if (array == null) return List.of();
        List<String> values = new ArrayList<>();
        for (Object value : (Object[]) array.getArray()) values.add(String.valueOf(value));
        return List.copyOf(values);
    }

    private static int bind(PreparedStatement query, List<Object> parameters) throws SQLException {
        int index = 1;
        for (Object parameter : parameters) query.setObject(index++, parameter);
        return index;
    }

    private static int count(PreparedStatement query) throws SQLException {
        try (var rows = query.executeQuery()) {
            rows.next();
            return rows.getInt(1);
        }
    }

    <T> T read(String operation, ReportStore.Work<T> work) {
        try (Connection connection = dataSource.getConnection()) {
            return work.run(connection);
        } catch (SQLException error) {
            LOG.errorf("Feedback database operation '%s' failed (SQLSTATE %s)", operation, error.getSQLState());
            throw HttpError.unavailable("Les avis sont temporairement indisponibles.");
        }
    }

    <T> T transaction(String operation, ReportStore.Work<T> work) {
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
            LOG.errorf("Feedback database operation '%s' failed (SQLSTATE %s)", operation, error.getSQLState());
            throw HttpError.unavailable("Les avis sont temporairement indisponibles.");
        }
    }
}

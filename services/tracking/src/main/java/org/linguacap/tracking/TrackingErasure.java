package org.linguacap.tracking;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import io.agroal.api.AgroalDataSource;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import org.jboss.logging.Logger;
import org.linguacap.common.Actor;
import org.linguacap.common.HttpError;

/**
 * Effacement et export des données personnelles tenues par Suivi (EVO-049), routes internes appelées par Identités
 * (secret interne, jamais exposées par la passerelle), idempotentes et rejouables.
 *
 * <p>Sort de chaque table (inventaire du plan, §5.2) :
 * <ul>
 *   <li><b>E</b> (effacé) : les fils de l'élève dans les deux sens ({@code encouragements}) et leurs accusés de lecture
 *   ({@code message_reads}, aussi ceux que la personne a posés), ses questions et leurs messages
 *   ({@code course_questions}, {@code course_question_messages}), les avis reçus ou qui la concernent
 *   ({@code notifications}, titres et corps portent des noms), ses réglages ({@code notification_settings}), son nom
 *   retenu ({@code people}) et son équipe ({@code learner_contacts}) ; ses fils avec ses suiveurs (canal follower,
 *   EVO-022, par la même règle {@code learner_id}), leurs accusés de lecture ({@code follower_message_reads}, élève ou
 *   suiveur) et les synthèses hebdomadaires envoyées ({@code follower_digests}, élève ou suiveur) ; les vérifications
 *   du jour de ses rappels ({@code reminder_checks}, EVO-062) ; ses appareils abonnés aux notifications push
 *   ({@code push_subscriptions}, EVO-063) et les envois en attente qui la concernent ({@code push_queue}, EVO-078) ;
 *   sa présence « En ligne » ({@code presence}, EVO-081) ; ses réactions par émoji et celles posées sur ses
 *   messages effacés ({@code message_reactions}, EVO-129), ses pièces jointes et celles des messages effacés
 *   ({@code message_attachments}, EVO-129 ; fichiers effacés par Médias), ses groupes de discussion (messages, adhésions ;
 *   événements anonymisés) ;
 *   ses verdicts et ses
 *   avis de testeur ({@code test_results} et leur historique {@code test_result_events}, EVO-133 ; {@code module_reviews},
 *   EVO-058 ; l'auteur d'un « à retester » qu'elle a posé est anonymisé) ; ses avis et leurs réponses
 *   ({@code feedback}, {@code feedback_replies}, EVO-091, avis liés à ses notes et à sa recommandation compris), ses
 *   invitations à noter montrées ({@code feedback_prompts}) et son état ({@code feedback_states}) ; son réglage et ses
 *   choix d'aide contextuelle ({@code help_settings}, {@code help_choices}, EVO-119) ;</li>
 *   <li><b>A</b> (anonymisé) : ses signalements ({@code reports.reporter_id} à null, contexte technique vidé, texte
 *   gardé : il décrit un contenu), ceux qu'elle avait pris en charge ({@code assignee_id}), ses réponses et notes
 *   ({@code report_events.author_id}) ; l'extrait d'un signalement qui citait un message effacé est vidé ; un professeur
 *   ou un correcteur effacé disparaît de l'équipe des élèves ({@code learner_contacts}), un suiveur effacé de leurs
 *   suiveurs ({@code learner_contacts.follower_ids}) ; ses retours de testeur comme ses autres signalements ; un
 *   administrateur effacé ne figure plus sur les avis qu'il avait pris en compte ({@code module_reviews.handled_by}) ;
 *   ses notes ({@code ratings.rater_id} à null, motifs vidés, avis lié détaché ; chiffre, contenu, rôle, compte de test
 *   et dates gardés) et ses réponses à la note de recommandation ({@code nps_responses.respondent_id} à null), EVO-091 ;
 *   un administrateur effacé laisse ses réponses aux avis des autres sans auteur ({@code feedback_replies.author_id},
 *   affichées « Ancien membre de l'équipe ») et ne figure plus sur ceux qu'il avait traités
 *   ({@code feedback.handled_by}) ;</li>
 *   <li><b>G</b> (gardé) : messages et réponses d'un membre du personnel dans les fils et les questions des autres élèves
 *   (affichés « Ancien membre de l'équipe »), messages d'un suiveur effacé dans le fil de l'élève (affichés « Ancien
 *   suiveur », sans écriture possible), masquage ({@code hidden_by}), indicateurs et journal
 *   ({@code event_log}, {@code goals}, {@code sessions}, {@code activity}, {@code alerts}), identifiants seulement.</li>
 * </ul>
 */
@Path("/v1/internal/tracking")
@Produces(MediaType.APPLICATION_JSON)
public class TrackingErasure {
    private static final Logger LOG = Logger.getLogger(TrackingErasure.class);
    /** Lignes exportées au plus par liste (Identités borne le document à 5 Mo). */
    static final int EXPORT_LIMIT = 5000;

    @Inject Actor actor;
    @Inject AgroalDataSource dataSource;
    @Inject ObjectMapper json;

    /** Efface ou anonymise les données de la personne ; { counts } : lignes touchées par table (0 au rejeu). */
    @POST
    @Path("/erasure")
    @Consumes(MediaType.APPLICATION_JSON)
    public ErasureResult erase(ErasureRequest request) {
        actor.id();
        UUID userId = userId(request == null ? null : request.userId());
        if (request.role() != null && !ExchangeDirectory.ROLES.contains(request.role())) {
            throw HttpError.badRequest("Rôle inconnu : learner, teacher, staff, admin ou follower.");
        }
        try (Connection connection = dataSource.getConnection()) {
            connection.setAutoCommit(false);
            try {
                Map<String, Integer> counts = erase(connection, userId);
                connection.commit();
                LOG.infof("Tracking erasure done: %d rows", counts.values().stream().mapToInt(Integer::intValue).sum());
                return new ErasureResult(counts);
            } catch (SQLException | RuntimeException error) {
                connection.rollback();
                throw error;
            } finally {
                connection.setAutoCommit(true);
            }
        } catch (SQLException error) {
            LOG.errorf("Tracking erasure failed (SQLSTATE %s)", error.getSQLState());
            throw HttpError.unavailable("L’effacement est temporairement indisponible dans le suivi.");
        }
    }

    /** Part de Suivi de l'export des données (fils, questions, signalements, avis, réglages), sans nom de tiers. */
    @GET
    @Path("/personal-data")
    public ObjectNode personalData(@QueryParam("userId") String userIdValue) {
        actor.id();
        UUID userId = userId(userIdValue);
        try (Connection connection = dataSource.getConnection()) {
            return export(connection, json, userId);
        } catch (SQLException error) {
            LOG.errorf("Tracking personal data export failed (SQLSTATE %s)", error.getSQLState());
            throw HttpError.unavailable("L’export est temporairement indisponible dans le suivi.");
        }
    }

    private static UUID userId(String value) {
        return ExchangeRules.uuid(value, "Indiquez le compte concerné (userId).");
    }

    /**
     * Effacement dans la transaction de {@code connection}, sous un verrou consultatif propre au compte : chaque étape
     * est idempotente (un rejeu ne touche aucune ligne). L'ordre respecte les clés étrangères (messages d'une question
     * avant la question) et vide les extraits avant d'effacer les messages qu'ils citent.
     */
    static Map<String, Integer> erase(Connection connection, UUID userId) throws SQLException {
        ExchangeStore.lock(connection, "tracking.erasure:" + userId);
        Map<String, Integer> counts = new LinkedHashMap<>();
        counts.put("tracking.reports.excerpt", update(connection, """
                update tracking.reports set excerpt = '', updated_at = now()
                where excerpt <> '' and (
                    message_id in (select id from tracking.encouragements where learner_id = ?)
                    or question_message_id in (select m.id from tracking.course_question_messages m
                        join tracking.course_questions q on q.id = m.question_id where q.learner_id = ?))
                """, userId, userId));
        // Écoles (EVO-100) : extraits des messages entre élèves et des publications du fil effacés ci-dessous.
        counts.merge("tracking.reports.excerpt", update(connection, """
                update tracking.reports set excerpt = '', updated_at = now()
                where excerpt <> '' and (
                    peer_message_id in (select id from tracking.peer_messages where sender_id = ? or recipient_id = ?)
                    or wall_post_id in (select id from tracking.wall_posts where author_id = ?))
                """, userId, userId, userId), Integer::sum);
        counts.put("tracking.message_reads", update(connection,
                "delete from tracking.message_reads where learner_id = ? or reader_id = ?", userId, userId));
        counts.put("tracking.follower_message_reads", update(connection, """
                delete from tracking.follower_message_reads where learner_id = ? or follower_id = ? or reader_id = ?
                """, userId, userId, userId));
        counts.put("tracking.follower_digests", update(connection,
                "delete from tracking.follower_digests where learner_id = ? or follower_id = ?", userId, userId));
        counts.put("tracking.reminder_checks", update(connection,
                "delete from tracking.reminder_checks where recipient_id = ?", userId));
        counts.put("tracking.push_subscriptions", update(connection,
                "delete from tracking.push_subscriptions where user_id = ?", userId));
        counts.put("tracking.presence", update(connection,
                "delete from tracking.presence where user_id = ?", userId));
        // EVO-135 : rafale en cours de ses notifications push (derniers titres annoncés).
        counts.put("tracking.push_bursts", update(connection,
                "delete from tracking.push_bursts where user_id = ?", userId));
        counts.put("tracking.push_queue", update(connection, """
                delete from tracking.push_queue where recipient_id = ?
                    or message_id in (select id from tracking.encouragements where learner_id = ? or author_id = ?)
                    or notification_id in (select id from tracking.notifications where recipient_id = ? or learner_id = ?)
                    or ref_id in (select id from tracking.chat_group_messages where author_id = ?)
                """, userId, userId, userId, userId, userId, userId));
        // EVO-138 : « À traiter » déjà vus par la personne (point de départ des annonces sur ses appareils).
        counts.put("tracking.push_attention", update(connection,
                "delete from tracking.push_attention where user_id = ?", userId));
        // EVO-141 : invitations aux parties rapides reçues (E).
        counts.put("tracking.game_invitations", update(connection,
                "delete from tracking.game_invitations where recipient_id = ?", userId));
        // Pièces jointes (EVO-129) : celles de la personne et celles des messages effacés avec elle (fils de l'élève).
        counts.put("tracking.message_attachments", update(connection, """
                delete from tracking.message_attachments
                where owner_id = ? or message_id in (select id from tracking.encouragements where learner_id = ?)
                """, userId, userId));
        // Réactions (EVO-129) : celles de la personne et celles posées sur les messages effacés avec elle.
        counts.put("tracking.message_reactions", update(connection, """
                delete from tracking.message_reactions
                where user_id = ? or message_id in (select id from tracking.encouragements where learner_id = ?)
                """, userId, userId));
        counts.put("tracking.encouragements", update(connection,
                "delete from tracking.encouragements where learner_id = ?", userId));
        counts.put("tracking.course_question_messages", update(connection, """
                delete from tracking.course_question_messages
                where question_id in (select id from tracking.course_questions where learner_id = ?)
                """, userId));
        counts.put("tracking.course_questions", update(connection,
                "delete from tracking.course_questions where learner_id = ?", userId));
        counts.put("tracking.notifications", update(connection,
                "delete from tracking.notifications where recipient_id = ? or learner_id = ?", userId, userId));
        counts.put("tracking.notification_settings", update(connection,
                "delete from tracking.notification_settings where user_id = ?", userId));
        counts.put("tracking.people", update(connection, "delete from tracking.people where id = ?", userId));
        int contacts = update(connection, "delete from tracking.learner_contacts where learner_id = ?", userId);
        contacts += update(connection, """
                update tracking.learner_contacts
                set teacher_id = case when teacher_id = ? then null else teacher_id end,
                    reviewer_id = case when reviewer_id = ? then null else reviewer_id end, updated_at = now()
                where teacher_id = ? or reviewer_id = ?
                """, userId, userId, userId, userId);
        contacts += update(connection, """
                update tracking.learner_contacts set follower_ids = array_remove(follower_ids, ?), updated_at = now()
                where ? = any(follower_ids)
                """, userId, userId);
        counts.put("tracking.learner_contacts", contacts);
        int reports = update(connection, """
                update tracking.reports set reporter_id = null, technical = '{}', reporter_seen_at = null, updated_at = now()
                where reporter_id = ?
                """, userId);
        reports += update(connection, "update tracking.reports set assignee_id = null where assignee_id = ?", userId);
        counts.put("tracking.reports", reports);
        counts.put("tracking.report_events", update(connection,
                "update tracking.report_events set author_id = null where author_id = ?", userId));
        counts.put("tracking.test_results", update(connection,
                "delete from tracking.test_results where tester_id = ?", userId));
        // Historique des verdicts (EVO-133) : ceux du testeur effacés, l'auteur d'un « à retester » anonymisé.
        int verdictEvents = update(connection, "delete from tracking.test_result_events where tester_id = ?", userId);
        verdictEvents += update(connection,
                "update tracking.test_result_events set changed_by = null where changed_by = ?", userId);
        counts.put("tracking.test_result_events", verdictEvents);
        int reviews = update(connection, "delete from tracking.module_reviews where reviewer_id = ?", userId);
        reviews += update(connection,
                "update tracking.module_reviews set handled_by = null where handled_by = ?", userId);
        counts.put("tracking.module_reviews", reviews);
        // Avis et notes (EVO-091) : notes et recommandations anonymisées (leurs avis liés sont effacés ensuite).
        counts.put("tracking.ratings", update(connection, """
                update tracking.ratings set rater_id = null, reasons = '{}', feedback_id = null where rater_id = ?
                """, userId));
        counts.put("tracking.nps_responses", update(connection,
                "update tracking.nps_responses set respondent_id = null, feedback_id = null where respondent_id = ?",
                userId));
        int replies = update(connection, """
                delete from tracking.feedback_replies
                where feedback_id in (select id from tracking.feedback where author_id = ?)
                """, userId);
        replies += update(connection,
                "update tracking.feedback_replies set author_id = null where author_id = ?", userId);
        counts.put("tracking.feedback_replies", replies);
        int feedback = update(connection, "delete from tracking.feedback where author_id = ?", userId);
        feedback += update(connection,
                "update tracking.feedback set handled_by = null where handled_by = ?", userId);
        counts.put("tracking.feedback", feedback);
        counts.put("tracking.feedback_prompts", update(connection,
                "delete from tracking.feedback_prompts where user_id = ?", userId));
        counts.put("tracking.feedback_states", update(connection,
                "delete from tracking.feedback_states where user_id = ?", userId));
        // EVO-119 : réglage et choix de l'aide contextuelle (E).
        counts.put("tracking.help_settings", update(connection,
                "delete from tracking.help_settings where user_id = ?", userId));
        counts.put("tracking.help_choices", update(connection,
                "delete from tracking.help_choices where user_id = ?", userId));
        eraseSchools(connection, userId, counts);
        eraseGroups(connection, userId, counts);
        return counts;
    }

    /**
     * Groupes de discussion (EVO-129) : ses messages **effacés** (E, avec leurs réactions, l'extrait d'un signalement qui
     * les citait vidé) ; les événements qu'elle a faits ou subis (« a rejoint », « a quitté ») gardés sans identifiant (A :
     * « Compte supprimé ») ; ses adhésions effacées, un propriétaire remplacé par l'administrateur ou le membre le plus
     * ancien, un groupe vide fermé ; created_by mis à null.
     */
    private static void eraseGroups(Connection connection, UUID userId, Map<String, Integer> counts) throws SQLException {
        counts.merge("tracking.reports.excerpt", update(connection, """
                update tracking.reports set excerpt = '', updated_at = now()
                where excerpt <> '' and group_message_id in (
                    select id from tracking.chat_group_messages where author_id = ? and kind = 'text')
                """, userId), Integer::sum);
        counts.merge("tracking.message_reactions", update(connection, """
                delete from tracking.message_reactions
                where message_id in (select id from tracking.chat_group_messages where author_id = ? and kind = 'text')
                """, userId), Integer::sum);
        counts.merge("tracking.message_attachments", update(connection, """
                delete from tracking.message_attachments
                where message_id in (select id from tracking.chat_group_messages where author_id = ? and kind = 'text')
                """, userId), Integer::sum);
        int messages = update(connection,
                "delete from tracking.chat_group_messages where author_id = ? and kind = 'text'", userId);
        messages += update(connection,
                "update tracking.chat_group_messages set author_id = null where author_id = ?", userId);
        messages += update(connection,
                "update tracking.chat_group_messages set subject_id = null where subject_id = ?", userId);
        counts.put("tracking.chat_group_messages", messages);
        java.util.List<UUID> owned = new java.util.ArrayList<>();
        try (var query = connection.prepareStatement(
                "select group_id from tracking.chat_group_members where member_id = ? and role = 'owner'")) {
            query.setObject(1, userId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) owned.add(rows.getObject(1, UUID.class));
            }
        }
        counts.put("tracking.chat_group_members", update(connection,
                "delete from tracking.chat_group_members where member_id = ?", userId));
        for (UUID group : owned) GroupStore.handOver(connection, group);
        counts.put("tracking.chat_groups", update(connection,
                "update tracking.chat_groups set created_by = null where created_by = ?", userId));
    }

    /**
     * Écoles (EVO-099 à EVO-101) : journal anonymisé (A : noms « Compte supprimé », identifiants à null) ; publications du
     * fil et jusqu'où elle l'a lu (EVO-145), messages entre élèves envoyés ou reçus et leurs accusés, adhésions projetées,
     * état du compte et réglage du classement effacés (E).
     */
    private static void eraseSchools(Connection connection, UUID userId, Map<String, Integer> counts) throws SQLException {
        int journal = update(connection, """
                update tracking.activity_log set actor_id = null, actor_name = ? where actor_id = ?
                """, JournalRules.DELETED, userId);
        journal += update(connection, """
                update tracking.activity_log set learner_id = null, learner_name = ? where learner_id = ?
                """, JournalRules.DELETED, userId);
        journal += update(connection, """
                update tracking.activity_log set target_id = null, target_name = ? where target_id = ?
                """, JournalRules.DELETED, userId);
        counts.put("tracking.activity_log", journal);
        counts.put("tracking.wall_posts", update(connection, "delete from tracking.wall_posts where author_id = ?", userId));
        // EVO-145 : jusqu'où la personne a lu le fil de son école (E).
        counts.put("tracking.school_wall_reads", update(connection,
                "delete from tracking.school_wall_reads where reader_id = ?", userId));
        counts.put("tracking.peer_reads", update(connection,
                "delete from tracking.peer_reads where reader_id = ? or other_id = ?", userId, userId));
        counts.put("tracking.peer_messages", update(connection,
                "delete from tracking.peer_messages where sender_id = ? or recipient_id = ?", userId, userId));
        counts.put("tracking.school_members", update(connection,
                "delete from tracking.school_members where profile_id = ?", userId));
        counts.put("tracking.account_flags", update(connection,
                "delete from tracking.account_flags where account_id = ?", userId));
        counts.put("tracking.ranking_settings", update(connection,
                "delete from tracking.ranking_settings where learner_id = ?", userId));
        // EVO-120 : adhésions projetées aux classes (E) ; les classes projetées restent (G).
        counts.put("tracking.class_members", ClassStore.erase(connection, userId));
    }

    /**
     * Données de la personne tenues par Suivi : messages de ses fils (élève) et messages qu'elle a écrits ailleurs
     * (personnel), ses questions et ses réponses, ses signalements avec les réponses visibles (retours de testeur
     * compris), ses avis et ses réglages, ses verdicts et ses avis sur les modules de testeur (EVO-058), ses avis sur
     * LinguaKlar avec les réponses de l'équipe, ses notes, ses réponses à la note de recommandation et les invitations à
     * noter qui lui ont été montrées (EVO-091). Les auteurs du personnel sont désignés par leur rôle, jamais par leur nom.
     */
    static ObjectNode export(Connection connection, ObjectMapper json, UUID userId) throws SQLException {
        ObjectNode data = json.createObjectNode();
        ArrayNode messages = data.putArray("messages");
        try (var query = connection.prepareStatement("""
                select id, learner_id = ? as own_thread, channel, author_role, author_id = ? as mine, text, sent_at,
                       hidden_at is not null as hidden
                from tracking.encouragements where learner_id = ? or author_id = ?
                order by sent_at, id limit ?
                """)) {
            bind(query, userId, userId, userId, userId, EXPORT_LIMIT);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    messages.addObject().put("id", rows.getObject("id", UUID.class).toString())
                            .put("thread", rows.getBoolean("own_thread") ? "mine" : "learner")
                            .put("channel", rows.getString("channel")).put("authorRole", rows.getString("author_role"))
                            .put("mine", rows.getBoolean("mine")).put("text", rows.getString("text"))
                            .put("sentAt", instant(rows.getObject("sent_at", OffsetDateTime.class)))
                            .put("hidden", rows.getBoolean("hidden"));
                }
            }
        }
        ArrayNode questions = data.putArray("questions");
        Map<UUID, ArrayNode> questionMessages = new HashMap<>();
        try (var query = connection.prepareStatement("""
                select id, level_code, activity_id, activity_title, anchor_kind, excerpt, context, status, created_at
                from tracking.course_questions where learner_id = ? order by created_at, id limit ?
                """)) {
            bind(query, userId, EXPORT_LIMIT);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    UUID id = rows.getObject("id", UUID.class);
                    ObjectNode question = questions.addObject().put("id", id.toString())
                            .put("levelCode", rows.getString("level_code")).put("activityId", rows.getString("activity_id"))
                            .put("activityTitle", rows.getString("activity_title"))
                            .put("anchorKind", rows.getString("anchor_kind")).put("excerpt", rows.getString("excerpt"))
                            .put("context", rows.getString("context")).put("status", rows.getString("status"))
                            .put("createdAt", instant(rows.getObject("created_at", OffsetDateTime.class)));
                    questionMessages.put(id, question.putArray("messages"));
                }
            }
        }
        ArrayNode answers = data.putArray("answers");
        try (var query = connection.prepareStatement("""
                select m.question_id, m.author_role, m.author_id = ? as mine, m.text, m.created_at, q.learner_id = ? as own
                from tracking.course_question_messages m join tracking.course_questions q on q.id = m.question_id
                where q.learner_id = ? or m.author_id = ? order by m.created_at, m.id limit ?
                """)) {
            bind(query, userId, userId, userId, userId, EXPORT_LIMIT);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    UUID questionId = rows.getObject("question_id", UUID.class);
                    ObjectNode message = rows.getBoolean("own") && questionMessages.containsKey(questionId)
                            ? questionMessages.get(questionId).addObject() : answers.addObject();
                    message.put("authorRole", rows.getString("author_role")).put("mine", rows.getBoolean("mine"))
                            .put("text", rows.getString("text"))
                            .put("createdAt", instant(rows.getObject("created_at", OffsetDateTime.class)));
                }
            }
        }
        ArrayNode reports = data.putArray("reports");
        Map<UUID, ArrayNode> replies = new HashMap<>();
        try (var query = connection.prepareStatement("""
                select id, number, category, target_kind, activity_title, excerpt, context, screen, technical::text as technical,
                       text, status, resolution, created_at, feature_id
                from tracking.reports where reporter_id = ? order by created_at, id limit ?
                """)) {
            bind(query, userId, EXPORT_LIMIT);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    UUID id = rows.getObject("id", UUID.class);
                    ObjectNode report = reports.addObject().put("number", rows.getLong("number"))
                            .put("category", rows.getString("category")).put("targetKind", rows.getString("target_kind"))
                            .put("activityTitle", rows.getString("activity_title")).put("excerpt", rows.getString("excerpt"))
                            .put("context", rows.getString("context")).put("screen", rows.getString("screen"))
                            .put("text", rows.getString("text")).put("status", rows.getString("status"))
                            .put("resolution", rows.getString("resolution"))
                            .put("createdAt", instant(rows.getObject("created_at", OffsetDateTime.class)));
                    if (rows.getString("feature_id") != null) report.put("featureId", rows.getString("feature_id"));
                    report.set("technical", readJson(json, rows.getString("technical")));
                    replies.put(id, report.putArray("events"));
                }
            }
        }
        if (!replies.isEmpty()) {
            try (var query = connection.prepareStatement("""
                    select report_id, kind, status, resolution, text, created_at from tracking.report_events
                    where report_id = any(?) and visible_to_reporter order by created_at, id
                    """)) {
                query.setArray(1, connection.createArrayOf("uuid", replies.keySet().toArray()));
                try (var rows = query.executeQuery()) {
                    while (rows.next()) {
                        replies.get(rows.getObject("report_id", UUID.class)).addObject()
                                .put("kind", rows.getString("kind")).put("status", rows.getString("status"))
                                .put("resolution", rows.getString("resolution")).put("text", rows.getString("text"))
                                .put("createdAt", instant(rows.getObject("created_at", OffsetDateTime.class)));
                    }
                }
            }
        }
        ArrayNode written = data.putArray("reportReplies");
        try (var query = connection.prepareStatement("""
                select e.kind, e.text, e.created_at, r.number from tracking.report_events e
                join tracking.reports r on r.id = e.report_id
                where e.author_id = ? and e.text is not null and r.reporter_id is distinct from ?
                order by e.created_at, e.id limit ?
                """)) {
            bind(query, userId, userId, EXPORT_LIMIT);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    written.addObject().put("reportNumber", rows.getLong("number")).put("kind", rows.getString("kind"))
                            .put("text", rows.getString("text"))
                            .put("createdAt", instant(rows.getObject("created_at", OffsetDateTime.class)));
                }
            }
        }
        ArrayNode notifications = data.putArray("notifications");
        try (var query = connection.prepareStatement("""
                select kind, title, body, link, created_at, read_at from tracking.notifications
                where recipient_id = ? order by created_at desc, id limit ?
                """)) {
            bind(query, userId, EXPORT_LIMIT);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    notifications.addObject().put("kind", rows.getString("kind")).put("title", rows.getString("title"))
                            .put("body", rows.getString("body")).put("link", rows.getString("link"))
                            .put("createdAt", instant(rows.getObject("created_at", OffsetDateTime.class)))
                            .put("readAt", instant(rows.getObject("read_at", OffsetDateTime.class)));
                }
            }
        }
        ArrayNode results = data.putArray("testResults");
        try (var query = connection.prepareStatement("""
                select feature_id, verdict, updated_at from tracking.test_results where tester_id = ?
                order by feature_id limit ?
                """)) {
            bind(query, userId, EXPORT_LIMIT);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    results.addObject().put("featureId", rows.getString("feature_id"))
                            .put("verdict", rows.getString("verdict"))
                            .put("updatedAt", instant(rows.getObject("updated_at", OffsetDateTime.class)));
                }
            }
        }
        ArrayNode reviews = data.putArray("moduleReviews");
        try (var query = connection.prepareStatement("""
                select module_id, module_title, level_code, language_id, rating, opinion, improvements, created_at,
                       updated_at, handled_at is not null as handled
                from tracking.module_reviews where reviewer_id = ? order by created_at, id limit ?
                """)) {
            bind(query, userId, EXPORT_LIMIT);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    reviews.addObject().put("moduleId", rows.getString("module_id"))
                            .put("moduleTitle", rows.getString("module_title")).put("levelCode", rows.getString("level_code"))
                            .put("languageId", rows.getString("language_id")).put("rating", rows.getInt("rating"))
                            .put("opinion", rows.getString("opinion")).put("improvements", rows.getString("improvements"))
                            .put("createdAt", instant(rows.getObject("created_at", OffsetDateTime.class)))
                            .put("updatedAt", instant(rows.getObject("updated_at", OffsetDateTime.class)))
                            .put("handled", rows.getBoolean("handled"));
                }
            }
        }
        exportFeedback(connection, data, userId);
        exportSchools(connection, data, userId);
        // Aide contextuelle (EVO-119) : réglage et choix par aide.
        HelpStore.State help = HelpStore.state(connection, userId);
        ObjectNode helpNode = data.putObject("help");
        helpNode.put("enabled", help.enabled()).put("resetAt", instant(help.resetAt()));
        ArrayNode helpChoices = helpNode.putArray("choices");
        for (HelpStore.Choice choice : help.choices()) {
            helpChoices.addObject().put("tipId", choice.tipId()).put("choice", choice.choice())
                    .put("until", instant(choice.until())).put("updatedAt", instant(choice.updatedAt()));
        }
        ArrayNode muted = data.putObject("notificationSettings").putArray("muted");
        try (var query = connection.prepareStatement("select muted from tracking.notification_settings where user_id = ?")) {
            query.setObject(1, userId);
            try (var rows = query.executeQuery()) {
                if (rows.next()) {
                    for (Object value : (Object[]) rows.getArray(1).getArray()) muted.add(String.valueOf(value));
                }
            }
        }
        return data;
    }

    /**
     * Avis et notes (EVO-091) : ses avis (réponses de l'équipe, sans signataire), ses notes avec leur commentaire, ses
     * réponses à la note de recommandation et les invitations à noter montrées.
     */
    private static void exportFeedback(Connection connection, ObjectNode data, UUID userId) throws SQLException {
        ArrayNode feedback = data.putArray("feedback");
        Map<UUID, ArrayNode> repliesOf = new HashMap<>();
        try (var query = connection.prepareStatement("""
                select id, number, kind, area, screen, text, status, created_at, updated_at, handled_at
                from tracking.feedback where author_id = ? order by created_at, id limit ?
                """)) {
            bind(query, userId, EXPORT_LIMIT);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    ObjectNode item = feedback.addObject();
                    item.put("number", rows.getLong("number")).put("kind", rows.getString("kind"))
                            .put("area", rows.getString("area")).put("screen", rows.getString("screen"))
                            .put("text", rows.getString("text")).put("status", rows.getString("status"))
                            .put("createdAt", instant(rows.getObject("created_at", OffsetDateTime.class)))
                            .put("updatedAt", instant(rows.getObject("updated_at", OffsetDateTime.class)))
                            .put("handledAt", instant(rows.getObject("handled_at", OffsetDateTime.class)));
                    repliesOf.put(rows.getObject("id", UUID.class), item.putArray("replies"));
                }
            }
        }
        try (var query = connection.prepareStatement("""
                select r.feedback_id, r.kind, r.text, r.created_at from tracking.feedback_replies r
                join tracking.feedback f on f.id = r.feedback_id
                where f.author_id = ? order by r.created_at, r.id limit ?
                """)) {
            bind(query, userId, EXPORT_LIMIT);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    ArrayNode replies = repliesOf.get(rows.getObject("feedback_id", UUID.class));
                    if (replies == null) continue;
                    replies.addObject().put("kind", rows.getString("kind")).put("text", rows.getString("text"))
                            .put("createdAt", instant(rows.getObject("created_at", OffsetDateTime.class)));
                }
            }
        }
        ArrayNode ratings = data.putArray("ratings");
        try (var query = connection.prepareStatement("""
                select r.target_kind, r.target_ref, r.target_title, r.level_code, r.language_id, r.rating, r.reasons,
                       f.text as comment, r.source, r.created_at, r.updated_at
                from tracking.ratings r left join tracking.feedback f on f.id = r.feedback_id
                where r.rater_id = ? order by r.created_at, r.id limit ?
                """)) {
            bind(query, userId, EXPORT_LIMIT);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    ObjectNode item = ratings.addObject();
                    item.put("targetKind", rows.getString("target_kind")).put("targetRef", rows.getString("target_ref"))
                            .put("targetTitle", rows.getString("target_title"))
                            .put("levelCode", rows.getString("level_code"))
                            .put("languageId", rows.getString("language_id")).put("rating", rows.getInt("rating"));
                    ArrayNode reasons = item.putArray("reasons");
                    for (String reason : FeedbackStore.strings(rows, "reasons")) reasons.add(reason);
                    item.put("comment", rows.getString("comment")).put("source", rows.getString("source"))
                            .put("createdAt", instant(rows.getObject("created_at", OffsetDateTime.class)))
                            .put("updatedAt", instant(rows.getObject("updated_at", OffsetDateTime.class)));
                }
            }
        }
        ArrayNode nps = data.putArray("npsResponses");
        try (var query = connection.prepareStatement("""
                select n.score, f.text as comment, n.created_at
                from tracking.nps_responses n left join tracking.feedback f on f.id = n.feedback_id
                where n.respondent_id = ? order by n.created_at, n.id limit ?
                """)) {
            bind(query, userId, EXPORT_LIMIT);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    nps.addObject().put("score", rows.getInt("score")).put("comment", rows.getString("comment"))
                            .put("createdAt", instant(rows.getObject("created_at", OffsetDateTime.class)));
                }
            }
        }
        ArrayNode prompts = data.putArray("feedbackPrompts");
        try (var query = connection.prepareStatement("""
                select prompt_key, shown_at, answered_at, postponed_until, declined_at from tracking.feedback_prompts
                where user_id = ? order by shown_at, prompt_key limit ?
                """)) {
            bind(query, userId, EXPORT_LIMIT);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    prompts.addObject().put("promptKey", rows.getString("prompt_key"))
                            .put("shownAt", instant(rows.getObject("shown_at", OffsetDateTime.class)))
                            .put("answeredAt", instant(rows.getObject("answered_at", OffsetDateTime.class)))
                            .put("postponedUntil", instant(rows.getObject("postponed_until", OffsetDateTime.class)))
                            .put("declinedAt", instant(rows.getObject("declined_at", OffsetDateTime.class)));
                }
            }
        }
        // EVO-127 : ce que le compte a retiré (« Ne plus demander pour ceci »).
        ArrayNode declined = data.putArray("feedbackDeclined");
        for (String subject : FeedbackStore.declined(connection, userId)) declined.add(subject);
    }

    /**
     * Écoles (EVO-100, EVO-101) : ses publications du fil, ses messages envoyés à d'autres élèves et reçus d'eux (sans
     * leur nom : « mine » distingue les siens), son retrait du classement.
     */
    private static void exportSchools(Connection connection, ObjectNode data, UUID userId) throws SQLException {
        // EVO-141 : invitations reçues aux parties rapides (niveau, canal, date ; jamais le joueur qui attendait).
        ArrayNode invitations = data.putArray("gameInvitations");
        try (var query = connection.prepareStatement("""
                select level_code, channel, invited_at from tracking.game_invitations
                where recipient_id = ? order by invited_at limit ?
                """)) {
            bind(query, userId, EXPORT_LIMIT);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    invitations.addObject().put("levelCode", rows.getString("level_code")).put("channel", rows.getString("channel"))
                            .put("invitedAt", instant(rows.getObject("invited_at", OffsetDateTime.class)));
                }
            }
        }
        ArrayNode wall = data.putArray("wallPosts");
        try (var query = connection.prepareStatement("""
                select text, created_at, hidden_at is not null as hidden from tracking.wall_posts
                where author_id = ? order by created_at, id limit ?
                """)) {
            bind(query, userId, EXPORT_LIMIT);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    wall.addObject().put("text", rows.getString("text"))
                            .put("createdAt", instant(rows.getObject("created_at", OffsetDateTime.class)))
                            .put("hidden", rows.getBoolean("hidden"));
                }
            }
        }
        ArrayNode peers = data.putArray("peerMessages");
        try (var query = connection.prepareStatement("""
                select sender_id = ? as mine, text, sent_at, hidden_at is not null as hidden from tracking.peer_messages
                where sender_id = ? or recipient_id = ? order by sent_at, id limit ?
                """)) {
            bind(query, userId, userId, userId, EXPORT_LIMIT);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    peers.addObject().put("mine", rows.getBoolean("mine")).put("text", rows.getString("text"))
                            .put("sentAt", instant(rows.getObject("sent_at", OffsetDateTime.class)))
                            .put("hidden", rows.getBoolean("hidden"));
                }
            }
        }
        // Groupes de discussion (EVO-129) : ses groupes (nom, rôle) et ses messages, sans les autres membres.
        ArrayNode groups = data.putArray("groups");
        try (var query = connection.prepareStatement("""
                select g.name, g.kind, m.role, m.joined_at from tracking.chat_group_members m
                join tracking.chat_groups g on g.id = m.group_id where m.member_id = ? order by m.joined_at limit ?
                """)) {
            bind(query, userId, EXPORT_LIMIT);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    groups.addObject().put("name", rows.getString("name")).put("kind", rows.getString("kind"))
                            .put("role", rows.getString("role"))
                            .put("joinedAt", instant(rows.getObject("joined_at", OffsetDateTime.class)));
                }
            }
        }
        ArrayNode groupMessages = data.putArray("groupMessages");
        try (var query = connection.prepareStatement("""
                select g.name, c.text, c.sent_at, c.hidden_at is not null as hidden, c.deleted_at is not null as deleted
                from tracking.chat_group_messages c join tracking.chat_groups g on g.id = c.group_id
                where c.author_id = ? and c.kind = 'text' order by c.sent_at, c.id limit ?
                """)) {
            bind(query, userId, EXPORT_LIMIT);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    groupMessages.addObject().put("group", rows.getString("name")).put("text", rows.getString("text"))
                            .put("sentAt", instant(rows.getObject("sent_at", OffsetDateTime.class)))
                            .put("hidden", rows.getBoolean("hidden")).put("deleted", rows.getBoolean("deleted"));
                }
            }
        }
        try (var query = connection.prepareStatement("select hidden from tracking.ranking_settings where learner_id = ?")) {
            query.setObject(1, userId);
            try (var rows = query.executeQuery()) {
                data.putObject("ranking").put("hidden", rows.next() && rows.getBoolean(1));
            }
        }
    }

    private static int update(Connection connection, String sql, Object... parameters) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            bind(statement, parameters);
            return statement.executeUpdate();
        }
    }

    private static void bind(PreparedStatement statement, Object... parameters) throws SQLException {
        for (int index = 0; index < parameters.length; index++) statement.setObject(index + 1, parameters[index]);
    }

    private static String instant(OffsetDateTime value) {
        return MessageResource.instant(value);
    }

    private static JsonNode readJson(ObjectMapper json, String value) {
        try {
            return value == null ? json.createObjectNode() : json.readTree(value);
        } catch (java.io.IOException error) {
            return json.createObjectNode();
        }
    }

    /** role : rôle du compte effacé (learner, teacher, staff, admin) ; les étapes valent pour tous les rôles. */
    public record ErasureRequest(String userId, String role) {}

    public record ErasureResult(Map<String, Integer> counts) {}
}

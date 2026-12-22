package org.linguacap.tracking;

import io.agroal.api.AgroalDataSource;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.sql.Array;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.jboss.logging.Logger;
import org.linguacap.common.HttpError;

/**
 * Données des échanges dans le schéma tracking : messages (table historique des encouragements, canaux), accusés de
 * lecture, questions sur le cours, avis et réglages, personnes et équipe de chaque élève. Les droits sont décidés avant
 * l'appel (ExchangeRules) ; les débits et l'idempotence sont vérifiés ici, sous un verrou consultatif par auteur.
 *
 * <p>Canal follower (EVO-022) : un fil par paire (élève, suiveur), messages repérés par {@code follower_id} ; ses accusés
 * de lecture sont dans tracking.follower_message_reads et ses non-lus ne comptent jamais dans ceux des autres canaux.
 */
@ApplicationScoped
class ExchangeStore {
    private static final Logger LOG = Logger.getLogger(ExchangeStore.class);
    private static final String MESSAGE_COLUMNS =
            "id, learner_id, channel, author_id, author_role, text, sent_at, alert_id, resumed_at, hidden_at, follower_id,"
                    + " author_school_name, reply_to_id, deleted_at, attachment_count";
    private static final String QUESTION_COLUMNS = """
            id, learner_id, language_id, level_code, track_version_id, activity_id, activity_title, anchor_kind, anchor_ref,
            anchor_index, excerpt, context, session_id, status, created_at, updated_at, learner_seen_at, staff_seen_at
            """;

    /** Une personne retenue par l'instance n'est pas réécrite pendant ce délai tant que son nom, son rôle et sa photo restent les mêmes. */
    static final long REMEMBERED_NANOS = Duration.ofMinutes(10).toNanos();
    private static final int REMEMBERED_MAX = 20_000;

    /** Attente de la notification push d'un message envoyé (EVO-078). */
    static final Duration PUSH_WAIT = Duration.ofSeconds(3);

    @Inject AgroalDataSource dataSource;
    @Inject Pushes pushes;

    /** Personnes écrites par l'instance (valeurs et moment, horloge {@code System.nanoTime}). */
    private final Map<UUID, Remembered> remembered = new ConcurrentHashMap<>();

    private record Remembered(Person person, long at) {}

    @FunctionalInterface
    interface Work<T> {
        T run(Connection connection) throws SQLException;
    }

    // --- Personnes et équipe des élèves ------------------------------------------------------------------------

    /** Personne vue par Suivi : nom affiché, rôle chez Identités et adresse de sa photo (null sans photo). */
    record Person(UUID id, String name, String role, String photoUrl) {}

    /**
     * Retient le nom, le rôle et la photo de personnes lues chez Identités. Une ligne inchangée n'est pas réécrite (la
     * date de passage est rafraîchie au plus une fois par heure) ; une personne déjà écrite par l'instance avec les mêmes
     * valeurs il y a moins de 10 min n'est pas renvoyée à la base (le résumé des notifications, relu toutes les 30 s, ne
     * coûte plus d'écriture).
     */
    void remember(Collection<Person> people) {
        List<Person> valid = people.stream().filter(person -> person != null && person.id() != null
                && person.name() != null && !person.name().isBlank() && ExchangeDirectory.ROLES.contains(person.role()))
                .toList();
        long now = System.nanoTime();
        Map<UUID, Person> unique = new LinkedHashMap<>();
        for (Person person : valid) {
            Remembered known = remembered.get(person.id());
            if (known != null && known.person().equals(person) && now - known.at() < REMEMBERED_NANOS) continue;
            unique.put(person.id(), person);
        }
        if (unique.isEmpty()) return;
        try {
            transaction("remember people", connection -> {
                try (var upsert = connection.prepareStatement("""
                        insert into tracking.people (id, display_name, role, photo_url)
                        select * from unnest(?::uuid[], ?::text[], ?::text[], ?::text[])
                        on conflict (id) do update set display_name = excluded.display_name, role = excluded.role,
                            photo_url = excluded.photo_url, seen_at = now()
                        where people.display_name is distinct from excluded.display_name
                           or people.role is distinct from excluded.role
                           or people.photo_url is distinct from excluded.photo_url
                           or people.seen_at < now() - interval '1 hour'
                        """)) {
                    upsert.setArray(1, connection.createArrayOf("uuid", unique.keySet().toArray()));
                    upsert.setArray(2, connection.createArrayOf("text",
                            unique.values().stream().map(p -> ExchangeRules.clip(p.name().strip(), 160)).toArray()));
                    upsert.setArray(3, connection.createArrayOf("text", unique.values().stream().map(Person::role).toArray()));
                    upsert.setArray(4, connection.createArrayOf("text", unique.values().stream()
                            .map(p -> p.photoUrl() == null || p.photoUrl().length() > 2048 ? null : p.photoUrl()).toArray()));
                    upsert.executeUpdate();
                }
                return null;
            });
            if (remembered.size() > REMEMBERED_MAX) remembered.clear();
            for (Person person : unique.values()) remembered.put(person.id(), new Remembered(person, now));
        } catch (RuntimeException error) {
            // Les noms servent à l'affichage : une écriture manquée ne bloque pas l'échange.
            LOG.warn("People cache not updated");
        }
    }

    Map<UUID, Person> people(Collection<UUID> ids) {
        Map<UUID, Person> people = new HashMap<>();
        if (ids.isEmpty()) return people;
        return read("read people", connection -> people(connection, ids));
    }

    static Map<UUID, Person> people(Connection connection, Collection<UUID> ids) throws SQLException {
        Map<UUID, Person> people = new HashMap<>();
        if (ids.isEmpty()) return people;
        try (var query = connection.prepareStatement(
                "select id, display_name, role, photo_url from tracking.people where id = any(?)")) {
            query.setArray(1, connection.createArrayOf("uuid", new LinkedHashSet<>(ids).toArray()));
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    UUID id = rows.getObject("id", UUID.class);
                    people.put(id, new Person(id, rows.getString("display_name"), rows.getString("role"),
                            rows.getString("photo_url")));
                }
            }
        }
        return people;
    }

    /**
     * Élèves dont l'appelant est peut-être le correcteur désigné : équipe tirée des événements d'Identités, et élèves
     * ayant un fil « reviewer ». Candidats seulement : Identités confirme le droit en direct.
     */
    List<UUID> reviewCandidates(UUID reviewerId) {
        return read("read review candidates", connection -> {
            List<UUID> ids = new ArrayList<>();
            try (var query = connection.prepareStatement("""
                    select learner_id from tracking.learner_contacts where reviewer_id = ?
                    union select distinct learner_id from tracking.encouragements where channel = 'reviewer'
                    union select distinct learner_id from tracking.course_questions where status <> 'closed'
                        and learner_id not in (select learner_id from tracking.learner_contacts where teacher_id is not null)
                    """)) {
                query.setObject(1, reviewerId);
                try (var rows = query.executeQuery()) {
                    while (rows.next()) ids.add(rows.getObject(1, UUID.class));
                }
            }
            return ids;
        });
    }

    // --- Messages -----------------------------------------------------------------------------------------------

    /**
     * hiddenAt : masqué par la modération (EVO-048), texte servi à l'administration seule ; followerId : suiveur du fil
     * (canal follower seulement, null ailleurs) ; authorSchoolName (EVO-099) : école du professeur auteur, membre actif de
     * l'école de l'élève, figée à l'envoi (null sinon).
     */
    record MessageRow(UUID id, UUID learnerId, String channel, UUID authorId, String authorRole, String text,
                      OffsetDateTime sentAt, UUID alertId, OffsetDateTime resumedAt, OffsetDateTime hiddenAt,
                      UUID followerId, String authorSchoolName, UUID replyToId, OffsetDateTime deletedAt,
                      int attachmentCount) {
        MessageRow(UUID id, UUID learnerId, String channel, UUID authorId, String authorRole, String text,
                   OffsetDateTime sentAt, UUID alertId, OffsetDateTime resumedAt, OffsetDateTime hiddenAt,
                   UUID followerId, String authorSchoolName) {
            this(id, learnerId, channel, authorId, authorRole, text, sentAt, alertId, resumedAt, hiddenAt, followerId,
                    authorSchoolName, null, null, 0);
        }

        boolean hidden() {
            return hiddenAt != null;
        }

        /** Supprimé par son auteur (EVO-129) : texte vidé, réactions et pièces jointes effacées. */
        boolean deleted() {
            return deletedAt != null;
        }
    }

    /**
     * Dernier message d'un fil, nombre de messages et non-lus du lecteur (messages de l'autre côté après sa lecture). Pour
     * le canal follower, le suiveur du fil est celui du dernier message.
     */
    record ThreadRow(UUID learnerId, String channel, MessageRow last, int count, int unread) {
        UUID followerId() {
            return last == null ? null : last.followerId();
        }
    }

    /**
     * Fils ayant au moins un message, pour ces élèves (tous si null) et ces canaux.
     *
     * @param learnerReader le lecteur est l'élève (non-lus : messages du personnel), sinon le personnel (messages de l'élève)
     */
    List<ThreadRow> threads(Collection<UUID> learnerIds, Collection<String> channels, UUID readerId, boolean learnerReader) {
        if (channels.contains(ExchangeRules.FOLLOWER)) {
            throw new IllegalArgumentException("Les fils follower se lisent par followerThreads");
        }
        if (learnerIds != null && learnerIds.isEmpty() || channels.isEmpty()) return List.of();
        return read("read threads", connection -> {
            List<ThreadRow> threads = new ArrayList<>();
            try (var query = connection.prepareStatement("""
                    with scope as (
                        select e.* from tracking.encouragements e
                        where (?::uuid[] is null or e.learner_id = any(?::uuid[])) and e.channel = any(?::text[])
                    ), last as (
                        select distinct on (learner_id, channel) * from scope order by learner_id, channel, sent_at desc, id desc
                    ), counts as (
                        select s.learner_id, s.channel, count(*) as total,
                               count(*) filter (where (s.author_role in ('learner', 'account')) <> ? and s.deleted_at is null
                                                  and s.sent_at > coalesce(r.read_until, '-infinity'::timestamptz)) as unread
                        from scope s
                        left join tracking.message_reads r
                               on r.learner_id = s.learner_id and r.channel = s.channel and r.reader_id = ?
                        group by s.learner_id, s.channel
                    )
                    select l.id, l.learner_id, l.channel, l.author_id, l.author_role, l.text, l.sent_at, l.alert_id,
                           l.resumed_at, l.hidden_at, l.follower_id, l.author_school_name, l.reply_to_id, l.deleted_at,
                           l.attachment_count, c.total, c.unread
                    from last l join counts c on c.learner_id = l.learner_id and c.channel = l.channel
                    """)) {
                Array ids = learnerIds == null ? null : connection.createArrayOf("uuid", learnerIds.toArray());
                query.setArray(1, ids);
                query.setArray(2, ids);
                query.setArray(3, connection.createArrayOf("text", channels.toArray()));
                query.setBoolean(4, learnerReader);
                query.setObject(5, readerId);
                try (var rows = query.executeQuery()) {
                    while (rows.next()) {
                        threads.add(new ThreadRow(rows.getObject("learner_id", UUID.class), rows.getString("channel"),
                                message(rows), rows.getInt("total"), rows.getInt("unread")));
                    }
                }
            }
            return threads;
        });
    }

    /** Page d'un fil : messages envoyés avant {@code before} (tous si null), du plus ancien au plus récent. */
    List<MessageRow> page(UUID learnerId, String channel, OffsetDateTime before, int limit) {
        return read("read thread", connection -> {
            List<MessageRow> messages = new ArrayList<>();
            try (var query = connection.prepareStatement("select " + MESSAGE_COLUMNS + """
                     from tracking.encouragements
                    where learner_id = ? and channel = ? and (?::timestamptz is null or sent_at < ?::timestamptz)
                    order by sent_at desc, id desc limit ?
                    """)) {
                query.setObject(1, learnerId);
                query.setString(2, channel);
                query.setObject(3, before);
                query.setObject(4, before);
                query.setInt(5, limit);
                try (var rows = query.executeQuery()) {
                    while (rows.next()) messages.add(message(rows));
                }
            }
            java.util.Collections.reverse(messages);
            return messages;
        });
    }

    /** Lectures d'un fil : lecteur → jusqu'où il a lu. */
    Map<UUID, OffsetDateTime> reads(UUID learnerId, String channel) {
        return read("read thread reads", connection -> {
            Map<UUID, OffsetDateTime> reads = new HashMap<>();
            try (var query = connection.prepareStatement(
                    "select reader_id, read_until from tracking.message_reads where learner_id = ? and channel = ?")) {
                query.setObject(1, learnerId);
                query.setString(2, channel);
                try (var rows = query.executeQuery()) {
                    while (rows.next()) reads.put(rows.getObject(1, UUID.class), rows.getObject(2, OffsetDateTime.class));
                }
            }
            return reads;
        });
    }

    /** Message envoyé, ou message déjà enregistré pour ce clientId (replay). */
    record Sent(MessageRow message, boolean replay) {}

    /**
     * Enregistre un message dans un fil. Sous le verrou de l'auteur : un clientId déjà vu renvoie le message enregistré
     * (le même fil seulement, 409 sinon) ; au-delà de 20 messages en 10 minutes, 409 ; une alerte jointe (professeur
     * référent) est marquée encouragée et doit concerner cet élève.
     */
    Sent send(UUID learnerId, String channel, UUID authorId, String authorRole, String text, UUID clientId, UUID alertId) {
        return send(learnerId, channel, null, authorId, authorRole, text, clientId, alertId);
    }

    Sent send(UUID learnerId, String channel, UUID followerId, UUID authorId, String authorRole, String text,
              UUID clientId, UUID alertId) {
        return send(learnerId, channel, followerId, authorId, authorRole, text, clientId, alertId, null);
    }

    /** Envoi avec la réponse à un message du même fil (EVO-129, {@code replyToId}, null sinon). */
    Sent send(UUID learnerId, String channel, UUID followerId, UUID authorId, String authorRole, String text,
              UUID clientId, UUID alertId, UUID replyToId) {
        return send(learnerId, channel, followerId, authorId, authorRole, text, clientId, alertId, replyToId, List.of());
    }

    /** Envoi avec ses pièces jointes (EVO-129), contrôlées et rattachées par Médias avant l'appel. */
    Sent send(UUID learnerId, String channel, UUID followerId, UUID authorId, String authorRole, String text,
              UUID clientId, UUID alertId, UUID replyToId, List<MessageFiles.Attachment> attachments) {
        Sent sent = transaction("send message", connection -> send(connection, learnerId, channel, followerId, authorId,
                authorRole, text, clientId, alertId, replyToId, attachments));
        // EVO-078 : notification push aussitôt (attendue dans la requête, au plus 3 s ; le traitement rattrape sinon).
        if (!sent.replay()) pushes.dispatch(PUSH_WAIT);
        return sent;
    }

    static Sent send(Connection connection, UUID learnerId, String channel, UUID authorId, String authorRole, String text,
                     UUID clientId, UUID alertId) throws SQLException {
        return send(connection, learnerId, channel, null, authorId, authorRole, text, clientId, alertId);
    }

    /** Envoi dans un fil ; {@code followerId} : suiveur du fil pour le canal follower, null pour les autres canaux. */
    static Sent send(Connection connection, UUID learnerId, String channel, UUID followerId, UUID authorId,
                     String authorRole, String text, UUID clientId, UUID alertId) throws SQLException {
        return send(connection, learnerId, channel, followerId, authorId, authorRole, text, clientId, alertId, null);
    }

    /**
     * Envoi dans un fil, en réponse à {@code replyToId} (EVO-129) : un message du même fil, ni supprimé ni masqué (404
     * sinon) ; null pour un message sans citation.
     */
    static Sent send(Connection connection, UUID learnerId, String channel, UUID followerId, UUID authorId,
                     String authorRole, String text, UUID clientId, UUID alertId, UUID replyToId) throws SQLException {
        return send(connection, learnerId, channel, followerId, authorId, authorRole, text, clientId, alertId, replyToId,
                List.of());
    }

    static Sent send(Connection connection, UUID learnerId, String channel, UUID followerId, UUID authorId,
                     String authorRole, String text, UUID clientId, UUID alertId, UUID replyToId,
                     List<MessageFiles.Attachment> attachments) throws SQLException {
        lock(connection, "tracking.author:" + authorId);
        if (clientId != null) {
            try (var query = connection.prepareStatement("select " + MESSAGE_COLUMNS
                    + " from tracking.encouragements where author_id = ? and client_id = ?")) {
                query.setObject(1, authorId);
                query.setObject(2, clientId);
                try (var rows = query.executeQuery()) {
                    if (rows.next()) {
                        MessageRow existing = message(rows);
                        if (!existing.learnerId().equals(learnerId) || !existing.channel().equals(channel)
                                || !Objects.equals(existing.followerId(), followerId)) {
                            throw HttpError.conflict("Cet identifiant d’envoi a déjà servi pour un autre message.");
                        }
                        return new Sent(existing, true);
                    }
                }
            }
        }
        ExchangeRules.checkRate(count(connection, """
                select count(*) from tracking.encouragements
                where author_id = ? and sent_at > clock_timestamp() - interval '10 minutes'
                """, authorId), ExchangeRules.MESSAGES_PER_WINDOW,
                "Trop de messages envoyés en peu de temps : réessayez dans quelques minutes.");
        if (alertId != null) {
            try (var alert = connection.prepareStatement("""
                    update tracking.alerts set encouraged_at = coalesce(encouraged_at, now()), updated_at = now()
                    where id = ? and learner_id = ? and status <> 'closed'
                    """)) {
                alert.setObject(1, alertId);
                alert.setObject(2, learnerId);
                if (alert.executeUpdate() == 0) {
                    throw HttpError.notFound("Cette alerte est close ou ne concerne pas cet élève.");
                }
            }
        }
        if (replyToId != null) {
            try (var cited = connection.prepareStatement("""
                    select 1 from tracking.encouragements
                    where id = ? and learner_id = ? and channel = ? and follower_id is not distinct from ?
                      and deleted_at is null and hidden_at is null
                    """)) {
                cited.setObject(1, replyToId);
                cited.setObject(2, learnerId);
                cited.setString(3, channel);
                cited.setObject(4, followerId);
                try (var rows = cited.executeQuery()) {
                    if (!rows.next()) throw HttpError.notFound(ExchangeRules.REPLY_GONE);
                }
            }
        }
        // Professeur membre actif de l'école de l'élève (EVO-099) : le nom de l'école est figé sur le message.
        Sent sent;
        try (var insert = connection.prepareStatement("""
                insert into tracking.encouragements (learner_id, author_id, text, alert_id, enrollment_id, channel,
                    author_role, client_id, sent_at, follower_id, reply_to_id, attachment_count, author_school_name)
                values (?, ?, ?, ?, (select enrollment_id from tracking.alerts where id = ?), ?, ?, ?, clock_timestamp(), ?, ?, ?,
                    (select left(s.name, 160) from tracking.school_members t
                     join tracking.schools s on s.id = t.school_id and s.status <> 'deleted'
                     join tracking.school_members l on l.school_id = t.school_id and l.profile_id = ?
                          and l.role = 'learner' and l.status = 'active'
                     where t.profile_id = ? and t.status = 'active' and t.role in ('principal', 'teacher')
                       and ?::text = 'teacher' and s.name <> '' limit 1))
                returning""" + " " + MESSAGE_COLUMNS)) {
            insert.setObject(1, learnerId);
            insert.setObject(2, authorId);
            insert.setString(3, text);
            insert.setObject(4, alertId);
            insert.setObject(5, alertId);
            insert.setString(6, channel);
            insert.setString(7, authorRole);
            insert.setObject(8, clientId);
            insert.setObject(9, followerId);
            insert.setObject(10, replyToId);
            insert.setInt(11, attachments.size());
            insert.setObject(12, learnerId);
            insert.setObject(13, authorId);
            insert.setString(14, authorRole);
            try (var rows = insert.executeQuery()) {
                rows.next();
                sent = new Sent(message(rows), false);
            }
        }
        MessageExtras.saveAttachments(connection, sent.message().id(), authorId, attachments);
        // Journal « qui a fait quoi » (EVO-099) : l'envoi, jamais le texte. Fil de l'équipe d'un compte qui n'est pas
        // élève (EVO-144) : même règle, ce compte en est la cible (aucun élève concerné).
        if (accountThread(connection, learnerId, channel)) {
            SchoolStore.own(connection, authorId, JournalRules.MESSAGE_SENT, null, learnerId, null, false);
        } else {
            SchoolStore.own(connection, authorId, JournalRules.MESSAGE_SENT, learnerId, followerId, null, false);
        }
        return sent;
    }

    /** Fil de l'équipe dont le titulaire n'est pas élève (EVO-144), d'après le rôle retenu par Suivi. */
    static boolean accountThread(Connection connection, UUID ownerId, String channel) throws SQLException {
        if (!ExchangeRules.TEAM.equals(channel)) return false;
        try (var query = connection.prepareStatement("select role from tracking.people where id = ?")) {
            query.setObject(1, ownerId);
            try (var rows = query.executeQuery()) {
                return rows.next() && !ExchangeRules.LEARNER.equals(rows.getString(1));
            }
        }
    }

    /** Message d'un fil d'après son identifiant (null s'il n'existe pas), supprimé compris. */
    MessageRow message(UUID id) {
        return read("read message", connection -> message(connection, id));
    }

    static MessageRow message(Connection connection, UUID id) throws SQLException {
        try (var query = connection.prepareStatement("select " + MESSAGE_COLUMNS + " from tracking.encouragements where id = ?")) {
            query.setObject(1, id);
            try (var rows = query.executeQuery()) {
                return rows.next() ? message(rows) : null;
            }
        }
    }

    /**
     * Messages cités par des réponses (EVO-129), d'après leurs identifiants : ceux qui existent encore (supprimés
     * compris, marqués), quel que soit leur fil ; l'appelant vérifie qu'ils sont du fil affiché.
     */
    Map<UUID, MessageRow> messages(Collection<UUID> ids) {
        Map<UUID, MessageRow> found = new HashMap<>();
        if (ids.isEmpty()) return found;
        return read("read cited messages", connection -> {
            try (var query = connection.prepareStatement("select " + MESSAGE_COLUMNS
                    + " from tracking.encouragements where id = any(?)")) {
                query.setArray(1, connection.createArrayOf("uuid", new LinkedHashSet<>(ids).toArray()));
                try (var rows = query.executeQuery()) {
                    while (rows.next()) {
                        MessageRow row = message(rows);
                        found.put(row.id(), row);
                    }
                }
            }
            return found;
        });
    }

    /**
     * Supprime un message par son auteur (EVO-129) : texte vidé, citation et réactions effacées ; la ligne reste (« Message
     * supprimé » dans le fil, accusés et indicateurs intacts). Rejouée, sans effet. Renvoie le message supprimé.
     */
    MessageRow delete(UUID id, UUID authorId) {
        return transaction("delete message", connection -> delete(connection, id, authorId));
    }

    static MessageRow delete(Connection connection, UUID id, UUID authorId) throws SQLException {
        try (var update = connection.prepareStatement("""
                update tracking.encouragements set text = '', deleted_at = coalesce(deleted_at, clock_timestamp())
                where id = ? and author_id = ?
                """)) {
            update.setObject(1, id);
            update.setObject(2, authorId);
            if (update.executeUpdate() == 0) throw HttpError.notFound("Ce message est introuvable.");
        }
        try (var reactions = connection.prepareStatement("delete from tracking.message_reactions where message_id = ?")) {
            reactions.setObject(1, id);
            reactions.executeUpdate();
        }
        return message(connection, id);
    }

    /**
     * Accusé de lecture jusqu'au message {@code upTo} (404 s'il n'est pas de ce fil) ; la lecture n'avance jamais en
     * arrière. Renvoie les non-lus restants du lecteur.
     */
    int markRead(UUID learnerId, String channel, UUID readerId, UUID upTo, boolean learnerReader) {
        return transaction("mark thread read", connection -> markRead(connection, learnerId, channel, readerId, upTo, learnerReader));
    }

    static int markRead(Connection connection, UUID learnerId, String channel, UUID readerId, UUID upTo,
                        boolean learnerReader) throws SQLException {
        OffsetDateTime sentAt;
        try (var query = connection.prepareStatement(
                "select sent_at from tracking.encouragements where id = ? and learner_id = ? and channel = ?")) {
            query.setObject(1, upTo);
            query.setObject(2, learnerId);
            query.setString(3, channel);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) throw HttpError.notFound("Ce message ne fait pas partie de ce fil.");
                sentAt = rows.getObject(1, OffsetDateTime.class);
            }
        }
        try (var upsert = connection.prepareStatement("""
                insert into tracking.message_reads (learner_id, channel, reader_id, read_until) values (?, ?, ?, ?)
                on conflict (learner_id, channel, reader_id) do update
                set read_until = greatest(message_reads.read_until, excluded.read_until), updated_at = now()
                """)) {
            upsert.setObject(1, learnerId);
            upsert.setString(2, channel);
            upsert.setObject(3, readerId);
            upsert.setObject(4, sentAt);
            upsert.executeUpdate();
        }
        return unread(connection, List.of(learnerId), channel, readerId, learnerReader);
    }

    /**
     * Messages non lus d'un lecteur : messages de l'autre côté envoyés après sa lecture, dans les fils de ces élèves
     * (tous si null) et de ce canal (tous si null), hors canal follower (compté par {@link #followerUnread}).
     */
    int unread(Collection<UUID> learnerIds, String channel, UUID readerId, boolean learnerReader) {
        if (learnerIds != null && learnerIds.isEmpty()) return 0;
        return read("count unread", connection -> unread(connection, learnerIds, channel, readerId, learnerReader));
    }

    static int unread(Connection connection, Collection<UUID> learnerIds, String channel, UUID readerId,
                              boolean learnerReader) throws SQLException {
        try (var query = connection.prepareStatement("""
                select count(*) from tracking.encouragements e
                left join tracking.message_reads r on r.learner_id = e.learner_id and r.channel = e.channel and r.reader_id = ?
                where (?::uuid[] is null or e.learner_id = any(?::uuid[])) and (?::text is null or e.channel = ?::text)
                  and e.channel <> 'follower' and e.deleted_at is null
                  and (e.author_role in ('learner', 'account')) <> ?
                  and e.sent_at > coalesce(r.read_until, '-infinity'::timestamptz)
                """)) {
            Array ids = learnerIds == null ? null : connection.createArrayOf("uuid", learnerIds.toArray());
            query.setObject(1, readerId);
            query.setArray(2, ids);
            query.setArray(3, ids);
            query.setString(4, channel);
            query.setString(5, channel);
            query.setBoolean(6, learnerReader);
            try (var rows = query.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        }
    }

    /**
     * Encouragements de l'ancienne route et de la fiche élève : messages du personnel du canal « teacher », les plus
     * récents d'abord (forme inchangée ; les messages de l'élève et des autres canaux n'y figurent pas).
     */
    List<MessageRow> encouragements(UUID learnerId) {
        return read("read encouragements", connection -> {
            List<MessageRow> messages = new ArrayList<>();
            try (var query = connection.prepareStatement("select " + MESSAGE_COLUMNS + """
                     from tracking.encouragements
                    where learner_id = ? and channel = 'teacher' and author_role <> 'learner' and deleted_at is null
                    order by sent_at desc, id desc
                    """)) {
                query.setObject(1, learnerId);
                try (var rows = query.executeQuery()) {
                    while (rows.next()) messages.add(message(rows));
                }
            }
            return messages;
        });
    }

    private static MessageRow message(ResultSet rows) throws SQLException {
        return new MessageRow(rows.getObject("id", UUID.class), rows.getObject("learner_id", UUID.class),
                rows.getString("channel"), rows.getObject("author_id", UUID.class), rows.getString("author_role"),
                rows.getString("text"), rows.getObject("sent_at", OffsetDateTime.class),
                rows.getObject("alert_id", UUID.class), rows.getObject("resumed_at", OffsetDateTime.class),
                rows.getObject("hidden_at", OffsetDateTime.class), rows.getObject("follower_id", UUID.class),
                rows.getString("author_school_name"), rows.getObject("reply_to_id", UUID.class),
                rows.getObject("deleted_at", OffsetDateTime.class), rows.getInt("attachment_count"));
    }

    // --- Canal follower (EVO-022) -------------------------------------------------------------------------------

    /**
     * Fils follower ayant au moins un message, groupés par (élève, suiveur), pour cet élève et ce suiveur (chacun
     * optionnel, au moins un des deux).
     *
     * @param learnerReader le lecteur est l'élève (non-lus : messages du suiveur), sinon le suiveur ou l'administration
     *                      (messages de l'élève)
     */
    List<ThreadRow> followerThreads(UUID learnerId, UUID followerId, UUID readerId, boolean learnerReader) {
        return read("read follower threads", connection -> followerThreads(connection, learnerId, followerId, readerId,
                learnerReader));
    }

    static List<ThreadRow> followerThreads(Connection connection, UUID learnerId, UUID followerId, UUID readerId,
                                           boolean learnerReader) throws SQLException {
        if (learnerId == null && followerId == null) throw new IllegalArgumentException("élève ou suiveur requis");
        List<ThreadRow> threads = new ArrayList<>();
        try (var query = connection.prepareStatement("""
                with scope as (
                    select e.* from tracking.encouragements e
                    where e.channel = 'follower' and (?::uuid is null or e.learner_id = ?::uuid)
                      and (?::uuid is null or e.follower_id = ?::uuid)
                ), last as (
                    select distinct on (learner_id, follower_id) * from scope
                    order by learner_id, follower_id, sent_at desc, id desc
                ), counts as (
                    select s.learner_id, s.follower_id, count(*) as total,
                           count(*) filter (where (s.author_role = 'learner') <> ? and s.deleted_at is null
                                              and s.sent_at > coalesce(r.read_until, '-infinity'::timestamptz)) as unread
                    from scope s
                    left join tracking.follower_message_reads r
                           on r.learner_id = s.learner_id and r.follower_id = s.follower_id and r.reader_id = ?
                    group by s.learner_id, s.follower_id
                )
                select l.id, l.learner_id, l.channel, l.author_id, l.author_role, l.text, l.sent_at, l.alert_id,
                       l.resumed_at, l.hidden_at, l.follower_id, l.author_school_name, l.reply_to_id, l.deleted_at,
                       l.attachment_count, c.total, c.unread
                from last l join counts c on c.learner_id = l.learner_id and c.follower_id = l.follower_id
                order by l.sent_at desc, l.id desc
                """)) {
            query.setObject(1, learnerId);
            query.setObject(2, learnerId);
            query.setObject(3, followerId);
            query.setObject(4, followerId);
            query.setBoolean(5, learnerReader);
            query.setObject(6, readerId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    threads.add(new ThreadRow(rows.getObject("learner_id", UUID.class), ExchangeRules.FOLLOWER,
                            message(rows), rows.getInt("total"), rows.getInt("unread")));
                }
            }
        }
        return threads;
    }

    /** Page du fil d'un élève et d'un suiveur : messages envoyés avant {@code before} (tous si null), du plus ancien au plus récent. */
    List<MessageRow> followerPage(UUID learnerId, UUID followerId, OffsetDateTime before, int limit) {
        return read("read follower thread", connection -> followerPage(connection, learnerId, followerId, before, limit));
    }

    static List<MessageRow> followerPage(Connection connection, UUID learnerId, UUID followerId, OffsetDateTime before,
                                         int limit) throws SQLException {
        List<MessageRow> messages = new ArrayList<>();
        try (var query = connection.prepareStatement("select " + MESSAGE_COLUMNS + """
                 from tracking.encouragements
                where learner_id = ? and channel = 'follower' and follower_id = ?
                  and (?::timestamptz is null or sent_at < ?::timestamptz)
                order by sent_at desc, id desc limit ?
                """)) {
            query.setObject(1, learnerId);
            query.setObject(2, followerId);
            query.setObject(3, before);
            query.setObject(4, before);
            query.setInt(5, limit);
            try (var rows = query.executeQuery()) {
                while (rows.next()) messages.add(message(rows));
            }
        }
        java.util.Collections.reverse(messages);
        return messages;
    }

    /** Lectures du fil d'un élève et d'un suiveur : lecteur (élève ou suiveur) → jusqu'où il a lu. */
    Map<UUID, OffsetDateTime> followerReads(UUID learnerId, UUID followerId) {
        return read("read follower thread reads", connection -> followerReads(connection, learnerId, followerId));
    }

    static Map<UUID, OffsetDateTime> followerReads(Connection connection, UUID learnerId, UUID followerId)
            throws SQLException {
        Map<UUID, OffsetDateTime> reads = new HashMap<>();
        try (var query = connection.prepareStatement("""
                select reader_id, read_until from tracking.follower_message_reads where learner_id = ? and follower_id = ?
                """)) {
            query.setObject(1, learnerId);
            query.setObject(2, followerId);
            try (var rows = query.executeQuery()) {
                while (rows.next()) reads.put(rows.getObject(1, UUID.class), rows.getObject(2, OffsetDateTime.class));
            }
        }
        return reads;
    }

    /**
     * Accusé de lecture du fil d'un élève et d'un suiveur jusqu'au message {@code upTo} (404 s'il n'est pas de ce fil) ;
     * la lecture n'avance jamais en arrière. Le lecteur est l'élève ou le suiveur du fil. Renvoie ses non-lus restants
     * dans ce fil.
     */
    int markFollowerRead(UUID learnerId, UUID followerId, UUID readerId, UUID upTo, boolean learnerReader) {
        return transaction("mark follower thread read", connection -> markFollowerRead(connection, learnerId, followerId,
                readerId, upTo, learnerReader));
    }

    static int markFollowerRead(Connection connection, UUID learnerId, UUID followerId, UUID readerId, UUID upTo,
                                boolean learnerReader) throws SQLException {
        OffsetDateTime sentAt;
        try (var query = connection.prepareStatement("""
                select sent_at from tracking.encouragements
                where id = ? and learner_id = ? and channel = 'follower' and follower_id = ?
                """)) {
            query.setObject(1, upTo);
            query.setObject(2, learnerId);
            query.setObject(3, followerId);
            try (var rows = query.executeQuery()) {
                if (!rows.next()) throw HttpError.notFound("Ce message ne fait pas partie de ce fil.");
                sentAt = rows.getObject(1, OffsetDateTime.class);
            }
        }
        try (var upsert = connection.prepareStatement("""
                insert into tracking.follower_message_reads (learner_id, follower_id, reader_id, read_until)
                values (?, ?, ?, ?)
                on conflict (learner_id, follower_id, reader_id) do update
                set read_until = greatest(follower_message_reads.read_until, excluded.read_until), updated_at = now()
                """)) {
            upsert.setObject(1, learnerId);
            upsert.setObject(2, followerId);
            upsert.setObject(3, readerId);
            upsert.setObject(4, sentAt);
            upsert.executeUpdate();
        }
        return followerUnread(connection, List.of(learnerId), followerId, readerId, learnerReader);
    }

    /**
     * Messages non lus d'un lecteur dans les fils follower : messages de l'autre côté envoyés après sa lecture, pour ces
     * élèves (tous si null) et ce suiveur (tous si null).
     */
    int followerUnread(Collection<UUID> learnerIds, UUID followerId, UUID readerId, boolean learnerReader) {
        if (learnerIds != null && learnerIds.isEmpty()) return 0;
        return read("count follower unread", connection -> followerUnread(connection, learnerIds, followerId, readerId,
                learnerReader));
    }

    static int followerUnread(Connection connection, Collection<UUID> learnerIds, UUID followerId, UUID readerId,
                              boolean learnerReader) throws SQLException {
        if (learnerIds != null && learnerIds.isEmpty()) return 0;
        try (var query = connection.prepareStatement("""
                select count(*) from tracking.encouragements e
                left join tracking.follower_message_reads r
                       on r.learner_id = e.learner_id and r.follower_id = e.follower_id and r.reader_id = ?
                where e.channel = 'follower' and (?::uuid[] is null or e.learner_id = any(?::uuid[]))
                  and (?::uuid is null or e.follower_id = ?::uuid) and e.deleted_at is null
                  and (e.author_role = 'learner') <> ? and e.sent_at > coalesce(r.read_until, '-infinity'::timestamptz)
                """)) {
            Array ids = learnerIds == null ? null : connection.createArrayOf("uuid", learnerIds.toArray());
            query.setObject(1, readerId);
            query.setArray(2, ids);
            query.setArray(3, ids);
            query.setObject(4, followerId);
            query.setObject(5, followerId);
            query.setBoolean(6, learnerReader);
            try (var rows = query.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        }
    }

    // --- Questions sur le cours ---------------------------------------------------------------------------------

    /** hiddenAt : masqué par la modération (EVO-048), texte servi à l'administration seule. */
    record QuestionMessageRow(UUID id, UUID authorId, String authorRole, String text, OffsetDateTime createdAt,
                              OffsetDateTime hiddenAt) {
        boolean hidden() {
            return hiddenAt != null;
        }
    }

    record QuestionRow(UUID id, UUID learnerId, String languageId, String levelCode, UUID trackVersionId,
                       String activityId, String activityTitle, ExchangeRules.Anchor anchor, String context,
                       UUID sessionId, String status, OffsetDateTime createdAt, OffsetDateTime updatedAt,
                       OffsetDateTime learnerSeenAt, OffsetDateTime staffSeenAt, List<QuestionMessageRow> messages) {}

    /** Nouvelle question d'un élève, avec l'ancre vérifiée et le premier message. */
    record NewQuestion(UUID learnerId, String languageId, String levelCode, UUID trackVersionId, String activityId,
                       String activityTitle, ExchangeRules.Anchor anchor, String context, UUID sessionId, String text,
                       UUID clientId) {}

    /** Question enregistrée, ou question déjà enregistrée pour ce clientId (replay). */
    record Asked(QuestionRow question, boolean replay) {}

    /**
     * Enregistre une question. Sous le verrou de l'élève : un clientId déjà vu renvoie la question enregistrée ; 30
     * questions par jour (Paris) et 5 questions ouvertes au plus sur un même élément, sinon 409.
     */
    Asked ask(NewQuestion question, OffsetDateTime now) {
        return transaction("ask question", connection -> ask(connection, question, now));
    }

    static Asked ask(Connection connection, NewQuestion question, OffsetDateTime now) throws SQLException {
        lock(connection, "tracking.questions:" + question.learnerId());
        try (var query = connection.prepareStatement(
                "select id from tracking.course_questions where learner_id = ? and client_id = ?")) {
            query.setObject(1, question.learnerId());
            query.setObject(2, question.clientId());
            try (var rows = query.executeQuery()) {
                if (rows.next()) return new Asked(question(connection, rows.getObject(1, UUID.class)), true);
            }
        }
        try (var query = connection.prepareStatement(
                "select count(*) from tracking.course_questions where learner_id = ? and created_at >= ?")) {
            query.setObject(1, question.learnerId());
            query.setObject(2, ExchangeRules.dayStart(now));
            try (var rows = query.executeQuery()) {
                rows.next();
                ExchangeRules.checkRate(rows.getInt(1), ExchangeRules.QUESTIONS_PER_DAY,
                        "Vous avez déjà posé 30 questions aujourd’hui : vous pourrez en poser d’autres demain.");
            }
        }
        try (var query = connection.prepareStatement("""
                select count(*) from tracking.course_questions
                where learner_id = ? and level_code = ? and activity_id = ? and anchor_kind = ?
                  and anchor_ref is not distinct from ? and status = 'open'
                """)) {
            query.setObject(1, question.learnerId());
            query.setString(2, question.levelCode());
            query.setString(3, question.activityId());
            query.setString(4, question.anchor().kind());
            query.setString(5, question.anchor().ref());
            try (var rows = query.executeQuery()) {
                rows.next();
                ExchangeRules.checkRate(rows.getInt(1), ExchangeRules.OPEN_PER_ELEMENT,
                        "Vous avez déjà 5 questions en attente sur cet élément : attendez une réponse avant d’en poser une autre.");
            }
        }
        UUID id;
        try (var insert = connection.prepareStatement("""
                insert into tracking.course_questions (learner_id, language_id, level_code, track_version_id, activity_id,
                    activity_title, anchor_kind, anchor_ref, anchor_index, excerpt, context, session_id, client_id,
                    created_at, updated_at, learner_seen_at)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, clock_timestamp(), clock_timestamp(), clock_timestamp())
                returning id
                """)) {
            insert.setObject(1, question.learnerId());
            insert.setString(2, question.languageId());
            insert.setString(3, question.levelCode());
            insert.setObject(4, question.trackVersionId());
            insert.setString(5, question.activityId());
            insert.setString(6, ExchangeRules.clip(question.activityTitle(), ExchangeRules.TITLE_MAX));
            insert.setString(7, question.anchor().kind());
            insert.setString(8, question.anchor().ref());
            insert.setObject(9, question.anchor().index());
            insert.setString(10, question.anchor().excerpt());
            insert.setString(11, question.context());
            insert.setObject(12, question.sessionId());
            insert.setObject(13, question.clientId());
            try (var rows = insert.executeQuery()) {
                rows.next();
                id = rows.getObject(1, UUID.class);
            }
        }
        try (var insert = connection.prepareStatement("""
                insert into tracking.course_question_messages (question_id, author_id, author_role, text, created_at)
                values (?, ?, 'learner', ?, clock_timestamp())
                """)) {
            insert.setObject(1, id);
            insert.setObject(2, question.learnerId());
            insert.setString(3, question.text());
            insert.executeUpdate();
        }
        SchoolStore.own(connection, question.learnerId(), JournalRules.QUESTION_ASKED, question.learnerId(), null, null,
                false);
        return new Asked(question(connection, id), false);
    }

    /** Question et ses messages, ou 404. */
    QuestionRow question(UUID id) {
        return read("read question", connection -> question(connection, id));
    }

    static QuestionRow question(Connection connection, UUID id) throws SQLException {
        List<QuestionRow> found = questions(connection, "q.id = ?", List.of(id), 1);
        if (found.isEmpty()) throw HttpError.notFound("Question introuvable.");
        return found.get(0);
    }

    /**
     * Questions de ces élèves (tous si null), les plus récemment actives d'abord.
     *
     * @param level    niveau et activité (questions d'une activité, toutes versions du niveau), ou null
     * @param status   état demandé, ou null pour tous
     */
    List<QuestionRow> questions(Collection<UUID> learnerIds, String languageId, String level, String activityId,
                                String status, int limit) {
        if (learnerIds != null && learnerIds.isEmpty()) return List.of();
        return read("list questions", connection -> {
            List<String> where = new ArrayList<>();
            List<Object> values = new ArrayList<>();
            if (learnerIds != null) {
                where.add("q.learner_id = any(?)");
                values.add(connection.createArrayOf("uuid", learnerIds.toArray()));
            }
            if (languageId != null) {
                where.add("q.language_id = ?");
                values.add(languageId);
            }
            if (level != null) {
                where.add("q.level_code = ? and q.activity_id = ?");
                values.add(level);
                values.add(activityId);
            }
            if (status != null) {
                where.add("q.status = ?");
                values.add(status);
            }
            return questions(connection, where.isEmpty() ? "true" : String.join(" and ", where), values, limit);
        });
    }

    private static List<QuestionRow> questions(Connection connection, String where, List<Object> values, int limit)
            throws SQLException {
        Map<UUID, QuestionRow> found = new LinkedHashMap<>();
        Map<UUID, List<QuestionMessageRow>> messages = new HashMap<>();
        try (var query = connection.prepareStatement("select " + QUESTION_COLUMNS
                + " from tracking.course_questions q where " + where + " order by q.updated_at desc, q.id desc limit ?")) {
            int index = 1;
            for (Object value : values) query.setObject(index++, value);
            query.setInt(index, limit);
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    UUID id = rows.getObject("id", UUID.class);
                    List<QuestionMessageRow> list = new ArrayList<>();
                    messages.put(id, list);
                    found.put(id, new QuestionRow(id, rows.getObject("learner_id", UUID.class), rows.getString("language_id"),
                            rows.getString("level_code"), rows.getObject("track_version_id", UUID.class),
                            rows.getString("activity_id"), rows.getString("activity_title"),
                            new ExchangeRules.Anchor(rows.getString("anchor_kind"), rows.getString("anchor_ref"),
                                    rows.getObject("anchor_index", Integer.class), rows.getString("excerpt")),
                            rows.getString("context"), rows.getObject("session_id", UUID.class), rows.getString("status"),
                            rows.getObject("created_at", OffsetDateTime.class), rows.getObject("updated_at", OffsetDateTime.class),
                            rows.getObject("learner_seen_at", OffsetDateTime.class),
                            rows.getObject("staff_seen_at", OffsetDateTime.class), list));
                }
            }
        }
        if (found.isEmpty()) return List.of();
        try (var query = connection.prepareStatement("""
                select question_id, id, author_id, author_role, text, created_at, hidden_at from tracking.course_question_messages
                where question_id = any(?) order by created_at, id
                """)) {
            query.setArray(1, connection.createArrayOf("uuid", found.keySet().toArray()));
            try (var rows = query.executeQuery()) {
                while (rows.next()) {
                    messages.get(rows.getObject("question_id", UUID.class)).add(new QuestionMessageRow(
                            rows.getObject("id", UUID.class), rows.getObject("author_id", UUID.class),
                            rows.getString("author_role"), rows.getString("text"),
                            rows.getObject("created_at", OffsetDateTime.class),
                            rows.getObject("hidden_at", OffsetDateTime.class)));
                }
            }
        }
        return List.copyOf(found.values());
    }

    /** Message ajouté à une question, ou message déjà enregistré pour ce clientId (replay). */
    record Posted(QuestionRow question, boolean replay) {}

    /**
     * Réponse du personnel (la question passe à « answered ») ou relance de l'élève (« open »). Sous le verrou de
     * l'auteur : clientId déjà vu → question telle qu'enregistrée ; 20 messages par auteur et par 10 minutes.
     */
    Posted post(UUID questionId, UUID authorId, String authorRole, String text, UUID clientId) {
        return transaction("post question message", connection -> post(connection, questionId, authorId, authorRole, text, clientId));
    }

    static Posted post(Connection connection, UUID questionId, UUID authorId, String authorRole, String text,
                       UUID clientId) throws SQLException {
        lock(connection, "tracking.author:" + authorId);
        try (var query = connection.prepareStatement(
                "select question_id from tracking.course_question_messages where author_id = ? and client_id = ?")) {
            query.setObject(1, authorId);
            query.setObject(2, clientId);
            try (var rows = query.executeQuery()) {
                if (rows.next()) {
                    if (!questionId.equals(rows.getObject(1, UUID.class))) {
                        throw HttpError.conflict("Cet identifiant d’envoi a déjà servi pour un autre message.");
                    }
                    return new Posted(question(connection, questionId), true);
                }
            }
        }
        ExchangeRules.checkRate(count(connection, """
                select count(*) from tracking.course_question_messages
                where author_id = ? and created_at > clock_timestamp() - interval '10 minutes'
                """, authorId), ExchangeRules.MESSAGES_PER_WINDOW,
                "Trop de messages envoyés en peu de temps : réessayez dans quelques minutes.");
        try (var lockQuestion = connection.prepareStatement(
                "select status from tracking.course_questions where id = ? for update")) {
            lockQuestion.setObject(1, questionId);
            try (var rows = lockQuestion.executeQuery()) {
                if (!rows.next()) throw HttpError.notFound("Question introuvable.");
            }
        }
        boolean learner = ExchangeRules.LEARNER.equals(authorRole);
        try (var insert = connection.prepareStatement("""
                insert into tracking.course_question_messages (question_id, author_id, author_role, text, client_id, created_at)
                values (?, ?, ?, ?, ?, clock_timestamp())
                """)) {
            insert.setObject(1, questionId);
            insert.setObject(2, authorId);
            insert.setString(3, authorRole);
            insert.setString(4, text);
            insert.setObject(5, clientId);
            insert.executeUpdate();
        }
        try (var update = connection.prepareStatement("""
                update tracking.course_questions set status = ?, updated_at = clock_timestamp(),
                    learner_seen_at = case when ? then clock_timestamp() else learner_seen_at end,
                    staff_seen_at = case when ? then staff_seen_at else clock_timestamp() end
                where id = ?
                """)) {
            update.setString(1, learner ? "open" : "answered");
            update.setBoolean(2, learner);
            update.setBoolean(3, learner);
            update.setObject(4, questionId);
            update.executeUpdate();
        }
        QuestionRow posted = question(connection, questionId);
        SchoolStore.own(connection, authorId, learner ? JournalRules.QUESTION_ASKED : JournalRules.QUESTION_ANSWERED,
                posted.learnerId(), null, null, false);
        return new Posted(posted, false);
    }

    /** Question close (résolue). */
    QuestionRow close(UUID questionId) {
        return transaction("close question", connection -> {
            try (var update = connection.prepareStatement(
                    "update tracking.course_questions set status = 'closed', updated_at = clock_timestamp() where id = ?")) {
                update.setObject(1, questionId);
                if (update.executeUpdate() == 0) throw HttpError.notFound("Question introuvable.");
            }
            return question(connection, questionId);
        });
    }

    /** Question vue par l'élève ou par la personne qui répond. */
    QuestionRow seen(UUID questionId, boolean learner) {
        return transaction("mark question seen", connection -> {
            try (var update = connection.prepareStatement(learner
                    ? "update tracking.course_questions set learner_seen_at = clock_timestamp() where id = ?"
                    : "update tracking.course_questions set staff_seen_at = clock_timestamp() where id = ?")) {
                update.setObject(1, questionId);
                if (update.executeUpdate() == 0) throw HttpError.notFound("Question introuvable.");
            }
            return question(connection, questionId);
        });
    }

    /** Questions ouvertes (sans réponse ou relancées) de ces élèves. */
    int openQuestions(Collection<UUID> learnerIds) {
        if (learnerIds.isEmpty()) return 0;
        return read("count open questions", connection -> count(connection,
                "select count(*) from tracking.course_questions where status = 'open' and learner_id = any(?)",
                connection.createArrayOf("uuid", learnerIds.toArray())));
    }

    /** Élèves ayant au moins une question ouverte. */
    List<UUID> learnersWithOpenQuestions() {
        return read("read open question learners", connection -> {
            List<UUID> ids = new ArrayList<>();
            try (var query = connection.prepareStatement(
                    "select distinct learner_id from tracking.course_questions where status = 'open'");
                 var rows = query.executeQuery()) {
                while (rows.next()) ids.add(rows.getObject(1, UUID.class));
            }
            return ids;
        });
    }

    /** Questions de l'élève dont une réponse du personnel n'a pas encore été vue. */
    int unseenAnswers(UUID learnerId) {
        return read("count unseen answers", connection -> count(connection, """
                select count(*) from tracking.course_questions q where q.learner_id = ? and exists (
                    select 1 from tracking.course_question_messages m
                    where m.question_id = q.id and m.author_role <> 'learner'
                      and m.created_at > coalesce(q.learner_seen_at, '-infinity'::timestamptz))
                """, learnerId));
    }

    // --- Avis et réglages ---------------------------------------------------------------------------------------

    record AvisRow(UUID id, String kind, String title, String body, String link, UUID learnerId, OffsetDateTime createdAt,
                   OffsetDateTime readAt) {}

    /**
     * Avis d'un destinataire hors catégories masquées (catégorie : début du genre, avant « _ »), les plus récents
     * d'abord, avant {@code before} (tous si null).
     */
    List<AvisRow> avis(UUID recipientId, List<String> muted, OffsetDateTime before, int limit) {
        return read("read notifications", connection -> {
            List<AvisRow> items = new ArrayList<>();
            try (var query = connection.prepareStatement("""
                    select id, kind, title, body, link, learner_id, created_at, read_at from tracking.notifications
                    where recipient_id = ? and not (split_part(kind, '_', 1) = any(?::text[]))
                      and (?::timestamptz is null or created_at < ?::timestamptz)
                    order by created_at desc, id desc limit ?
                    """)) {
                query.setObject(1, recipientId);
                query.setArray(2, connection.createArrayOf("text", muted.toArray()));
                query.setObject(3, before);
                query.setObject(4, before);
                query.setInt(5, limit);
                try (var rows = query.executeQuery()) {
                    while (rows.next()) {
                        items.add(new AvisRow(rows.getObject("id", UUID.class), rows.getString("kind"), rows.getString("title"),
                                rows.getString("body"), rows.getString("link"), rows.getObject("learner_id", UUID.class),
                                rows.getObject("created_at", OffsetDateTime.class),
                                rows.getObject("read_at", OffsetDateTime.class)));
                    }
                }
            }
            return items;
        });
    }

    /** Avis non lus d'un destinataire, hors catégories masquées. */
    int unreadAvis(UUID recipientId, List<String> muted) {
        return read("count notifications", connection -> unreadAvis(connection, recipientId, muted));
    }

    private static int unreadAvis(Connection connection, UUID recipientId, List<String> muted) throws SQLException {
        try (var query = connection.prepareStatement("""
                select count(*) from tracking.notifications
                where recipient_id = ? and read_at is null and not (split_part(kind, '_', 1) = any(?::text[]))
                """)) {
            query.setObject(1, recipientId);
            query.setArray(2, connection.createArrayOf("text", muted.toArray()));
            try (var rows = query.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        }
    }

    /** Marque lus les avis donnés (ceux d'un autre destinataire sont ignorés), ou tous ; renvoie les non-lus restants. */
    int markAvisRead(UUID recipientId, List<UUID> ids, boolean all, List<String> muted) {
        return transaction("mark notifications read", connection -> {
            try (var update = connection.prepareStatement("""
                    update tracking.notifications set read_at = now()
                    where recipient_id = ? and read_at is null and (? or id = any(?::uuid[]))
                    """)) {
                update.setObject(1, recipientId);
                update.setBoolean(2, all);
                update.setArray(3, connection.createArrayOf("uuid", ids.toArray()));
                update.executeUpdate();
            }
            return unreadAvis(connection, recipientId, muted);
        });
    }

    /** Catégories d'avis masquées par ce compte (aucune par défaut). */
    List<String> muted(UUID userId) {
        return read("read notification settings", connection -> {
            try (var query = connection.prepareStatement("select muted from tracking.notification_settings where user_id = ?")) {
                query.setObject(1, userId);
                try (var rows = query.executeQuery()) {
                    if (!rows.next()) return List.of();
                    Object[] values = (Object[]) rows.getArray(1).getArray();
                    List<String> muted = new ArrayList<>();
                    for (Object value : values) muted.add(String.valueOf(value));
                    return List.copyOf(muted);
                }
            }
        });
    }

    List<String> saveMuted(UUID userId, List<String> muted) {
        return transaction("save notification settings", connection -> {
            try (var upsert = connection.prepareStatement("""
                    insert into tracking.notification_settings (user_id, muted) values (?, ?::text[])
                    on conflict (user_id) do update set muted = excluded.muted, updated_at = now()
                    """)) {
                upsert.setObject(1, userId);
                upsert.setArray(2, connection.createArrayOf("text", muted.toArray()));
                upsert.executeUpdate();
            }
            return muted;
        });
    }

    // --- Aides --------------------------------------------------------------------------------------------------

    /** Verrou consultatif de transaction : sérialise les écritures d'un même auteur (débit et idempotence exacts). */
    static void lock(Connection connection, String key) throws SQLException {
        try (var lock = connection.prepareStatement("select pg_advisory_xact_lock(hashtextextended(?, 0))")) {
            lock.setString(1, key);
            lock.executeQuery().close();
        }
    }

    private static int count(Connection connection, String sql, Object parameter) throws SQLException {
        try (var query = connection.prepareStatement(sql)) {
            query.setObject(1, parameter);
            try (var rows = query.executeQuery()) {
                rows.next();
                return rows.getInt(1);
            }
        }
    }

    <T> T read(String operation, Work<T> work) {
        try (Connection connection = dataSource.getConnection()) {
            return work.run(connection);
        } catch (SQLException error) {
            LOG.errorf("Exchange database operation '%s' failed (SQLSTATE %s)", operation, error.getSQLState());
            throw HttpError.unavailable("Les échanges sont temporairement indisponibles.");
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
            LOG.errorf("Exchange database operation '%s' failed (SQLSTATE %s)", operation, error.getSQLState());
            throw HttpError.unavailable("Les échanges sont temporairement indisponibles.");
        }
    }
}
